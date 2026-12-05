/**
 * The controller under the live settings controls: ONE function a control calls on a change.
 *
 * A change runs as soon as it is made. The old result stays drawn until the new answer's body has
 * landed; a newer change supersedes an older one in flight (the card's `token`), and a late result
 * from the older change is discarded entirely: never drawn, never moves `currentArtifactId`.
 */
import { buildRerunBody, readRerunEnd, readRerunRefusal } from "@/lib/answerControls";
import { ensureBody } from "@/lib/answersPaging";
import { getRerunTransport } from "@/lib/rerunTransport";
import { IDLE_RERUN, useCanvasStore } from "@/store/useCanvasStore";

const inflight = new Map<string, AbortController>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export async function requestRerun(cardId: string, chosen: Record<string, string>): Promise<void> {
  const transport = getRerunTransport();
  if (!transport) return;
  const st = useCanvasStore.getState();
  const controls = st.controls[cardId];
  if (!controls) return;
  const prev = st.rerun[cardId] ?? IDLE_RERUN;

  // 1. Nothing the server did not offer is ever sent.
  const body = buildRerunBody(controls, chosen, prev.searched);
  if (!body) return;

  // 2. The old result stays drawn.
  const token = prev.token + 1;
  inflight.get(cardId)?.abort();
  const ac = new AbortController();
  inflight.set(cardId, ac);
  st.patchRerun(cardId, { token, status: "updating", pending: chosen, reason: undefined, traceId: undefined, why: undefined });

  // 4. Still the card's latest change? A moved card has no state under this id, which is also "no".
  const live = () => useCanvasStore.getState().rerun[cardId]?.token === token;
  const settle = (patch: Parameters<typeof st.patchRerun>[1]) => useCanvasStore.getState().patchRerun(cardId, { pending: undefined, ...patch });

  // 3.
  let res: Awaited<ReturnType<typeof transport.rerun>>;
  try {
    res = await transport.rerun(body, ac.signal);
  } catch (e) {
    res = { kind: "failed", traceId: null, message: e instanceof Error ? e.message : "re-run failed" };
  }
  if (!live()) return;
  if (inflight.get(cardId) === ac) inflight.delete(cardId);

  if (res.kind === "failed") {
    settle({ status: "failed", traceId: res.traceId, reason: res.message });
    return;
  }
  if (res.kind === "refused") {
    const r = readRerunRefusal(res.status, res.body);
    if (r.kind === "body_refused") settle({ status: "value_refused", reason: r.reason, pending: chosen });
    else if (r.kind === "not_here" || r.kind === "not_newest") settle({ status: "readonly", reason: r.reason, why: r.kind });
    else settle({ status: "failed", reason: r.reason });
    return;
  }

  // 5.
  const end = readRerunEnd(res.end);
  if (!end) {
    settle({ status: "failed" });
    return;
  }
  const reason = isRecord(res.end) && typeof res.end.reason === "string" ? res.end.reason : undefined;
  if (end.outcome === "failed") {
    // The run failed: the ordinary failure card, with its trace id when the data carries one.
    const tid = isRecord(res.end) && typeof res.end.trace_id === "string" && res.end.trace_id !== "" ? res.end.trace_id : null;
    settle({ status: "failed", reason, traceId: tid });
    return;
  }
  if (end.outcome === "value_refused") {
    settle({ status: "value_refused", reason, pending: chosen });
    return;
  }
  if (end.outcome === "measure_refused") {
    settle({ status: "measure_refused", reason });
    return;
  }
  const held = useCanvasStore.getState().artifacts.some((a) => a.id === end.id);
  useCanvasStore.getState().addRerunStub(end.id, end.rerun_of);
  await ensureBody(end.id);
  if (!live()) {
    // Superseded while its body was out: it is never drawn.
    if (!held) useCanvasStore.getState().removeArtifact(end.id);
    return;
  }
  if (useCanvasStore.getState().bodies[end.id] !== "loaded") {
    settle({ status: "failed" });
    return;
  }
  // The card moves ONLY once the new body has landed.
  useCanvasStore.getState().moveRerunCard(cardId, end.id, { status: "idle", lastRan: chosen, pending: undefined, reason: undefined, why: undefined });
}

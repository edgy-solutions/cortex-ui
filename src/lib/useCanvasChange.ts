/**
 * The controller under the canvas settings bar (`canvasSettings` flag).
 *
 * ONE bar change is ONE transport call: the canvas, the whole set, the version the bar was read
 * at, and the newest answer id of every card. Cortex never sends a request per card and never runs
 * a card itself. Each card is drawn as ITS result lands, and a result that belongs to an older
 * change than the canvas's latest admitted one is never drawn.
 *
 * A result arrives two ways: the transport's `onResult` push, and (until the server's columns
 * land) a bounded poll that reads the NEW answer's body until it carries an outcome. Both go
 * through `settle`, which a card takes once.
 */
import { readAnswerBody } from "@/lib/answersWire";
import { fetchAnswerBody } from "@/api/client";
import { readRerunEnd } from "@/lib/answerControls";
import {
  barOptions,
  buildCanvasChange,
  canvasCardKey,
  CANVAS_WAIT_FALLBACK_MS,
  CANVAS_WAIT_GRACE_MS,
  deriveGlobals,
  noResultSentence,
  normalizeOutcome,
  settingLabel,
  valueLabel,
  type CanvasSetting,
  type GlobalSetting,
} from "@/lib/canvasSettings";
import { getCanvasTransport, type CanvasAdmissionEntry } from "@/lib/canvasTransport";
import { ensureBody } from "@/lib/answersPaging";
import { useCanvasStore, type CanvasCardState } from "@/store/useCanvasStore";

const st = () => useCanvasStore.getState();

/** The cards' derived globals and their `controls`, read from the store. */
export function readCanvas(cardIds: readonly string[]): { globals: GlobalSetting[]; controls: ReturnType<typeof st>["controls"] } {
  const s = st();
  const byId = new Map(s.artifacts.map((a) => [a.id, a]));
  const globals = deriveGlobals(cardIds.map((id) => ({ answerId: id, settings: byId.get(id)?.resolved_intent?.settings })));
  return { globals, controls: s.controls };
}

/** What a card shows of the canvas values it is changing to (or was refused). */
function shownFor(answerId: string, globals: readonly GlobalSetting[], set: readonly CanvasSetting[], controls: ReturnType<typeof st>["controls"]): CanvasCardState["shown"] {
  const out: CanvasCardState["shown"] = [];
  for (const g of globals) {
    const s = set.find((x) => x.referent === g.referent && x.kind === g.kind);
    const m = g.members.find((x) => x.answerId === answerId);
    if (!s || !m) continue;
    const own = st().artifacts.find((a) => a.id === answerId)?.resolved_intent?.settings?.[m.param] as { value?: unknown; value_label?: unknown } | undefined;
    const computedWith = typeof own?.value_label === "string" && own.value_label !== "" ? own.value_label : typeof own?.value === "string" ? own.value : undefined;
    out.push({ label: settingLabel(g), valueLabel: valueLabel(g, controls, s.value), ...(computedWith !== undefined ? { computedWith } : {}) });
  }
  return out;
}

// ---- per-run bookkeeping (module state; keyed by canvas + version) ------------------------------

const claimed = new Set<string>();
const claimKey = (canvasId: string, version: number, answerId: string) => `${canvasId}\u0000${version}\u0000${answerId}`;

interface Poll {
  canvasId: string;
  version: number;
  entry: CanvasAdmissionEntry;
  idx: number;
  timer: ReturnType<typeof setTimeout> | null;
  deadline: ReturnType<typeof setTimeout> | null;
  reading: boolean;
  waitingVisible: boolean;
  stopped: boolean;
}
const polls = new Map<string, Poll>();
const pollKey = (canvasId: string, answerId: string) => `${canvasId}\u0000${answerId}`;
const READ_DELAYS_MS = [1000, 2000];
const READ_EVERY_MS = 4000;

const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

function stopPoll(p: Poll) {
  p.stopped = true;
  if (p.timer) clearTimeout(p.timer);
  if (p.deadline) clearTimeout(p.deadline);
  p.timer = p.deadline = null;
  if (polls.get(pollKey(p.canvasId, p.entry.answerId)) === p) polls.delete(pollKey(p.canvasId, p.entry.answerId));
  if (polls.size === 0 && typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
}

/** Stop the polls of a canvas; `belowVersion` keeps the newer ones. */
export function stopCanvasPolls(canvasId: string, belowVersion = Infinity): void {
  for (const p of [...polls.values()]) if (p.canvasId === canvasId && p.version < belowVersion) stopPoll(p);
}

function onVisibility() {
  if (!visible()) return;
  // One read each, then the schedule resumes.
  for (const p of [...polls.values()]) if (p.waitingVisible && !p.stopped) {
    p.waitingVisible = false;
    void read(p);
  }
}

function schedule(p: Poll) {
  if (p.stopped) return;
  const delay = p.idx < READ_DELAYS_MS.length ? READ_DELAYS_MS[p.idx]! : READ_EVERY_MS;
  p.timer = setTimeout(() => {
    p.timer = null;
    if (p.stopped) return;
    if (!visible()) {
      p.waitingVisible = true;
      return;
    }
    void read(p);
  }, delay);
}

async function read(p: Poll) {
  if (p.reading || p.stopped || !p.entry.newAnswerId) return;
  p.reading = true;
  const id = p.entry.newAnswerId;
  let raw: unknown;
  let status: number | undefined;
  try {
    raw = await fetchAnswerBody(id);
  } catch (e) {
    status = (e as { response?: { status?: number } })?.response?.status;
  }
  p.reading = false;
  if (p.stopped) return;
  if (status === 404) {
    stopPoll(p);
    markReadonly(p.canvasId, p.version, p.entry.answerId, "");
    return;
  }
  const body = readAnswerBody(raw, id);
  const outcome = body && typeof body.outcome === "string" && body.outcome !== "" ? body.outcome : undefined;
  if (outcome !== undefined) {
    stopPoll(p);
    const reason = typeof (raw as { reason?: unknown })?.reason === "string" ? ((raw as { reason: string }).reason) : undefined;
    void settle(p.canvasId, p.version, p.entry, normalizeOutcome(outcome), { reason, body });
    return;
  }
  p.idx += 1;
  schedule(p);
}

function startPoll(canvasId: string, version: number, entry: CanvasAdmissionEntry, deadlineAt: number) {
  stopCanvasPollFor(canvasId, entry.answerId);
  const p: Poll = { canvasId, version, entry, idx: 0, timer: null, deadline: null, reading: false, waitingVisible: false, stopped: false };
  polls.set(pollKey(canvasId, entry.answerId), p);
  if (polls.size === 1 && typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  // The deadline: the server's limit plus a grace, measured from admission receipt.
  p.deadline = setTimeout(() => {
    stopPoll(p);
    void settle(canvasId, version, entry, "failed", { reason: noResultSentence(entry.deadlineMs), traceId: entry.traceId ?? null });
  }, Math.max(0, deadlineAt - Date.now()));
  if (entry.newAnswerId) schedule(p);
}

function stopCanvasPollFor(canvasId: string, answerId: string) {
  const old = polls.get(pollKey(canvasId, answerId));
  if (old) stopPoll(old);
}

const deadlineAtOf = (entry: CanvasAdmissionEntry, receivedAt: number) =>
  receivedAt + (typeof entry.deadlineMs === "number" ? entry.deadlineMs + CANVAS_WAIT_GRACE_MS : CANVAS_WAIT_FALLBACK_MS);

/** A bar leaving: polls stop, and are picked up again where they were by `resumeCanvasPolls`. */
export function stopCanvasWork(canvasId: string): void {
  stopCanvasPolls(canvasId);
}

/** A bar returning to a canvas with a run in flight: poll the cards that have not landed. */
export function resumeCanvasPolls(canvasId: string): void {
  const run = st().canvasRun[canvasId];
  if (!run || run.version !== st().canvasSettings[canvasId]?.latestAdmitted) return;
  for (const e of run.entries) {
    if (!e.admitted || e.outcome !== undefined || run.landed[e.answerId] !== undefined) continue;
    if (claimed.has(claimKey(canvasId, run.version, e.answerId)) || polls.has(pollKey(canvasId, e.answerId))) continue;
    startPoll(canvasId, run.version, e, deadlineAtOf(e, run.receivedAt));
  }
}

const isLatest = (canvasId: string, version: number) => st().canvasSettings[canvasId]?.latestAdmitted === version;

function markReadonly(canvasId: string, version: number, answerId: string, reason: string) {
  if (!isLatest(canvasId, version)) return;
  const k = claimKey(canvasId, version, answerId);
  if (claimed.has(k)) return;
  claimed.add(k);
  const s = st();
  s.setCanvasCard(canvasCardKey(canvasId, answerId), { version, status: "readonly", reason: `This answer can't be changed from here${reason ? `. ${reason}` : ""}`, shown: [] });
  s.landCanvasCard(canvasId, version, answerId, "failed");
}

/**
 * A card's result. Taken once per card and version; discarded when the canvas has moved to a newer
 * admitted change. Only `applied` draws a new answer, and the card moves ONLY once its body landed.
 */
async function settle(
  canvasId: string,
  version: number,
  entry: CanvasAdmissionEntry,
  outcome: ReturnType<typeof normalizeOutcome>,
  info: { reason?: string; traceId?: string | null; body?: ReturnType<typeof readAnswerBody> },
): Promise<void> {
  if (!isLatest(canvasId, version)) return;
  const k = claimKey(canvasId, version, entry.answerId);
  if (claimed.has(k)) return;
  claimed.add(k);
  stopCanvasPollFor(canvasId, entry.answerId);
  const key = canvasCardKey(canvasId, entry.answerId);
  const reason = info.reason ?? entry.reason;
  const traceId = info.traceId ?? entry.traceId ?? null;
  const prior = st().canvasCard[key];
  const shown = prior?.shown ?? [];

  if (outcome === "applied") {
    const newId = entry.newAnswerId;
    if (newId) {
      const s = st();
      s.addRerunStub(newId, entry.answerId);
      if (info.body) s.applyAnswerBody(newId, info.body);
      else await ensureBody(newId);
      if (!isLatest(canvasId, version)) return;
      if (st().bodies[newId] !== "loaded") {
        st().setCanvasCard(key, { version, status: "failed", reason, traceId, shown });
        st().landCanvasCard(canvasId, version, entry.answerId, "failed");
        return;
      }
      st().setCanvasIdOf(newId, canvasId);
    }
    st().setCanvasCard(key, null);
    st().landCanvasCard(canvasId, version, entry.answerId, "applied");
    return;
  }
  const status = outcome === "measure_refused" ? "measure_refused" : outcome === "failed" ? "failed" : "value_refused";
  st().setCanvasCard(key, { version, status, reason, traceId: status === "failed" ? traceId : undefined, shown });
  st().landCanvasCard(canvasId, version, entry.answerId, outcome);
}

/** The transport's pushed results. Call once while a canvas bar is mounted; returns the unsubscribe. */
export function startCanvasResults(): () => void {
  const t = getCanvasTransport();
  if (!t) return () => {};
  return t.onResult((r) => {
    // The version is checked in `settle`, once, for every route a result can take.
    const entry = st().canvasRun[r.canvasId]?.entries.find((e) => e.answerId === r.ofAnswerId && e.admitted);
    if (!entry) return;
    const end = readRerunEnd(r.end);
    const data = (r.end ?? {}) as { reason?: unknown; trace_id?: unknown };
    const reason = typeof data.reason === "string" ? data.reason : undefined;
    const traceId = typeof data.trace_id === "string" && data.trace_id !== "" ? data.trace_id : null;
    // A push that names a new answer is the one to draw; the admission's own id is the fallback.
    const withId = end && end.outcome === "applied" ? { ...entry, newAnswerId: end.id } : entry;
    void settle(r.canvasId, r.settingVersion, withId, end ? end.outcome : "failed", { reason, traceId });
  });
}

/**
 * One bar change, or (no `change`) the request for a card that joined a canvas with set settings.
 * `cardIds` is the newest answer id of EVERY card the stage draws. Sends nothing when the value is
 * not one every card's options offered.
 */
export async function requestCanvasChange(a: { canvasId: string; cardIds: readonly string[]; change?: CanvasSetting }): Promise<void> {
  const transport = getCanvasTransport();
  if (!transport) return;
  const rec = st().canvasSettings[a.canvasId] ?? { settings: [], settingVersion: 0, latestAdmitted: 0 };
  const { globals, controls } = readCanvas(a.cardIds);
  if (a.change) {
    const g = globals.find((x) => x.referent === a.change!.referent && x.kind === a.change!.kind);
    const o = g ? barOptions(g, controls) : null;
    if (!o || !o.offered || !o.options.some((x) => x.value === a.change!.value)) return;
  } else if (rec.settings.length === 0) return;

  const req = buildCanvasChange({ canvasId: a.canvasId, current: rec.settings, change: a.change, settingVersion: rec.settingVersion, answerIds: a.cardIds });
  let res: Awaited<ReturnType<typeof transport.change>>;
  try {
    res = await transport.change(req, new AbortController().signal);
  } catch (e) {
    res = { kind: "failed", traceId: null, message: e instanceof Error ? e.message : "The change failed." };
  }

  const s = st();
  if (res.kind === "conflict") {
    // The bar redraws from the current set; nothing is marked updating.
    s.setCanvasSettings(a.canvasId, { settings: res.current.settings, settingVersion: res.current.settingVersion });
    return;
  }
  const prev = s.canvasRun[a.canvasId];
  if (res.kind === "refused" || res.kind === "failed") {
    s.setCanvasRun(a.canvasId, { version: prev?.version ?? 0, entries: prev?.entries ?? [], landed: prev?.landed ?? {}, receivedAt: prev?.receivedAt ?? Date.now(), error: res.kind === "refused" ? res.reason : res.message });
    return;
  }
  // Admitted. An older change's answer arriving after a newer one's is not drawn.
  if (res.settingVersion < (s.canvasSettings[a.canvasId]?.latestAdmitted ?? 0)) return;
  stopCanvasPolls(a.canvasId, res.settingVersion);
  const receivedAt = Date.now();
  s.setCanvasSettings(a.canvasId, { settings: req.settings, settingVersion: res.settingVersion, latestAdmitted: res.settingVersion });
  s.setCanvasRun(a.canvasId, { version: res.settingVersion, entries: res.entries, landed: {}, receivedAt });
  for (const e of res.entries) {
    const shown = shownFor(e.answerId, globals, req.settings, controls);
    const key = canvasCardKey(a.canvasId, e.answerId);
    s.setCanvasCard(key, { version: res.settingVersion, status: "updating", shown });
    if (!e.admitted || e.outcome !== undefined) {
      void settle(a.canvasId, res.settingVersion, e, normalizeOutcome(e.outcome), { reason: e.reason, traceId: e.traceId });
    } else {
      startPoll(a.canvasId, res.settingVersion, e, deadlineAtOf(e, receivedAt));
    }
  }
}

/** Test-only: drop the module's polls and claims. */
export function __resetCanvasChangeForTests(): void {
  for (const p of [...polls.values()]) stopPoll(p);
  claimed.clear();
}

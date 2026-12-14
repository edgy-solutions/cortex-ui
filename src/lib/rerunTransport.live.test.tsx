/**
 * THE LIVE RE-RUN, ON THE REAL ROUTES. No `setRerunTransport` anywhere in this file: the seam's
 * DEFAULT is what runs, so this file fails wherever production would leave the controls unwired
 * (until 0.4.12 the default was `null`, nothing set it, and no control ever drew live).
 *
 * The network is stubbed at the bottom only: `fetch` for the SSE stream (`rerunAnswer` in
 * src/api/client.ts, through @microsoft/fetch-event-source) and the axios adapter for
 * `GET /answers/{id}/body`. Everything between, the transport, `requestRerun`, the store, the real
 * HowThisWasRead panel and AnswerBody gate, is the code that ships.
 *
 * The wire shapes are BUILT from the producer at 24ed5d2c (0.4.101):
 * fixtures/captures/2026-12-14-rerun-wire-built-from-producer-24ed5d2c.json; its `origin` says how.
 * The request is checked against THAT file's InterviewRequest schema, because the BFF snapshot at
 * the sibling pin (0.4.92) predates `rerun` (client.requestSeal.test.ts lists `rerunAnswer` as
 * not-transport for that reason).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { AxiosAdapter } from "axios";
import type { Artifact } from "@/api/types";

const h = vi.hoisted(() => ({
  bodies: new Map<string, unknown>(),
  bodyAsks: [] as string[],
}));

vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>();
  const real = mod.default;
  const realCreate = real.create.bind(real);
  const adapter: AxiosAdapter = async (config) => {
    const m = /\/answers\/([^/]+)\/body$/.exec(String(config.url ?? ""));
    const id = m ? decodeURIComponent(m[1]!) : "";
    if (m) h.bodyAsks.push(id);
    const data = h.bodies.get(id);
    const status = data === undefined ? 404 : 200;
    const res = { data: data ?? { detail: "no artifact" }, status, statusText: "", headers: {}, config };
    if (status >= 400) throw new mod.AxiosError("refused", String(status), config, null, res);
    return res;
  };
  const wrapped = Object.assign(Object.create(real), {
    create: (cfg?: Parameters<typeof real.create>[0]) => {
      const inst = realCreate(cfg);
      inst.defaults.adapter = adapter;
      return inst;
    },
  });
  return { ...mod, default: wrapped };
});
vi.mock("@/components/registry/SemanticInterpreter", () => ({
  SemanticInterpreter: (props: Record<string, unknown>) => <span data-result>{`result:${String(props.artifactId)}`}</span>,
}));

import { HowThisWasRead } from "@/components/HUD/HowThisWasRead";
import { AnswerBody } from "@/components/AgenticCanvas/AnswerBody";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useInterviewStore } from "@/store/useInterviewStore";
import { ensureBody } from "@/lib/answersPaging";
import { MENU_ONLY_NOTE } from "@/components/HUD/SettingsControls";

interface Wire {
  interview_request: { properties: Record<string, unknown>; required: string[] };
  route: { method: string; path: string };
  rerun_fields: string[];
  rerun_forbids: string[];
  stream_end_applied: { id: string; rerun_of: string; outcome: string };
  stream_end_failed: { id: string; rerun_of: string; outcome: string };
  pipeline_error: { message: string };
  refusal_409: { detail: { cause: string; message: string; newest: string } };
  body_of_original: { id: string; controls: { params: { name: string; options: { value: string }[]; value: string }[] } } & Record<string, unknown>;
}
const W = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../fixtures/captures/2026-12-14-rerun-wire-built-from-producer-24ed5d2c.json"), "utf8"),
) as Wire;
const ORIG = W.body_of_original.id;
const PARAM = W.body_of_original.controls.params[0]!;
const OTHER = PARAM.options.map((o) => o.value).find((v) => v !== PARAM.value)!;

// ── the SSE side ───────────────────────────────────────────────────────────────────────────
interface Sent { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }
const sent: Sent[] = [];
type Reply = { kind: "sse"; events: [string, unknown][] } | { kind: "status"; status: number; json: unknown };
let reply: Reply = { kind: "sse", events: [] };

function sseResponse(events: [string, unknown][]): Response {
  const text = events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes); c.close(); } });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function headersOf(init?: RequestInit): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => (out[k] = v));
  return out;
}

const flush = () => act(async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); });

function Harness() {
  const id = useCanvasStore((s) => s.currentArtifactId)!;
  const artifact = useCanvasStore((s) => s.artifacts.find((a) => a.id === id))!;
  return (
    <div>
      <HowThisWasRead />
      <AnswerBody artifact={artifact} components={[]} />
    </div>
  );
}

/** A summary row for the original, its body read through the REAL body route. */
async function openOriginal(body: Record<string, unknown> = W.body_of_original) {
  h.bodies.set(ORIG, body);
  const row = {
    id: ORIG, status: "complete", question_text: "the question", summary: "", routing: null, rendered_output: null,
    resolved_intent: {}, created_at: 1, watermark: 0,
  } as unknown as Artifact;
  useCanvasStore.setState({ artifacts: [row], currentArtifactId: ORIG, bodies: {}, rerun: {}, rerunOf: {}, controls: {} });
  await ensureBody(ORIG);
  expect(useCanvasStore.getState().bodies[ORIG]).toBe("loaded"); // instrument: the body route was read
}

/** The new answer's body, as the producer's body route serves it for a re-run. */
function serveNew(id: string) {
  const b = W.body_of_original;
  h.bodies.set(id, { ...b, id, rerun_of: ORIG, outcome: "applied", controls: { ...b.controls, of: id } });
}

beforeEach(() => {
  sent.length = 0;
  h.bodies.clear();
  h.bodyAsks.length = 0;
  window.localStorage.setItem("cortex.answerControls", "1");
  useInterviewStore.setState({ groundingDisplayMode: "plain", isProcessing: false });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), method: String(init?.method), headers: headersOf(init), body: JSON.parse(String(init?.body)) });
      if (reply.kind === "status") {
        return new Response(JSON.stringify(reply.json), { status: reply.status, headers: { "content-type": "application/json" } });
      }
      return sseResponse(reply.events);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.removeItem("cortex.answerControls");
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null, controls: {}, rerun: {}, rerunOf: {}, bodies: {} });
});

const select = (c: ParentNode) => c.querySelector(`select[data-control="${PARAM.name}"]`) as HTMLSelectElement | null;

describe("the controls are live with nothing wired by hand", () => {
  it("the body route's controls draw a select, with no setRerunTransport call anywhere", async () => {
    await openOriginal();
    const { container } = render(<Harness />);
    const s = select(container);
    expect(s).not.toBeNull();
    expect([...s!.options].map((o) => o.value)).toEqual(PARAM.options.map((o) => o.value));
  });
});

describe("a change: ONE POST to the ask's route, its body inside the producer's schema", () => {
  it("sends {message: '', session_id, rerun: {of, bindings}} and nothing the producer refuses beside a rerun", async () => {
    await openOriginal();
    reply = { kind: "sse", events: [["stream_end", { ...W.stream_end_applied, rerun_of: ORIG }]] };
    serveNew(W.stream_end_applied.id);
    const { container } = render(<Harness />);
    fireEvent.change(select(container)!, { target: { value: OTHER } });
    await flush();

    expect(sent).toHaveLength(1);
    const s = sent[0]!;
    expect(s.method).toBe(W.route.method);
    expect(new URL(s.url, "http://x").pathname.endsWith(W.route.path)).toBe(true);
    expect(s.headers["content-type"]).toBe("application/json");
    expect(s.headers["x-trace-id"]).toMatch(/\S/);

    // The producer's InterviewRequest at 24ed5d2c: every key declared, every required key sent.
    const keys = Object.keys(s.body);
    expect(keys.filter((k) => !(k in W.interview_request.properties))).toEqual([]);
    expect(W.interview_request.required.filter((k) => !keys.includes(k))).toEqual([]);
    expect("rerun" in W.interview_request.properties).toBe(true); // instrument: the schema is one that has it

    // `_rerun_prestream`: nothing truthy beside a rerun, and no unknown key inside it.
    expect(W.rerun_forbids.filter((k) => (k === "message" ? String(s.body.message ?? "").trim() !== "" : Boolean(s.body[k])))).toEqual([]);
    const rr = s.body.rerun as Record<string, unknown>;
    expect(Object.keys(rr).filter((k) => !W.rerun_fields.includes(k))).toEqual([]);
    expect(rr.of).toBe(ORIG);
    expect(rr.bindings).toEqual({ [PARAM.name]: OTHER });
    expect(typeof s.body.session_id).toBe("string");
    expect(s.body.session_id).not.toBe("");
  });

  it("stream_end applied: the new answer's body is read from the body route and the card moves to it", async () => {
    await openOriginal();
    const newId = W.stream_end_applied.id;
    reply = { kind: "sse", events: [["route_decision", {}], ["stream_end", { ...W.stream_end_applied, rerun_of: ORIG }]] };
    serveNew(newId);
    const { container } = render(<Harness />);
    fireEvent.change(select(container)!, { target: { value: OTHER } });
    await flush();

    expect(h.bodyAsks).toContain(newId);
    expect(useCanvasStore.getState().currentArtifactId).toBe(newId);
    expect(useCanvasStore.getState().rerun[newId]?.status).toBe("idle");
    expect(useCanvasStore.getState().rerunOf[newId]).toBe(ORIG);
  });
});

describe("the server's refusals and failures, as it serves them", () => {
  it("409 rerun_not_newest before the stream: read-only, with the server's own sentence", async () => {
    await openOriginal();
    reply = { kind: "status", status: 409, json: W.refusal_409 };
    const { container } = render(<Harness />);
    fireEvent.change(select(container)!, { target: { value: OTHER } });
    await flush();

    expect(sent).toHaveLength(1);
    const st = useCanvasStore.getState().rerun[ORIG]!;
    expect(st.status).toBe("readonly");
    expect(st.reason).toBe(W.refusal_409.detail.message);
    expect(container.querySelector('[data-rerun-readonly="not_newest"]')?.textContent).toContain(W.refusal_409.detail.message);
    expect(useCanvasStore.getState().currentArtifactId).toBe(ORIG);
  });

  it("pipeline_error then stream_end failed: failed, with the error's sentence and the trace id this call sent", async () => {
    await openOriginal();
    reply = { kind: "sse", events: [["pipeline_error", W.pipeline_error], ["stream_end", { ...W.stream_end_failed, rerun_of: ORIG }]] };
    const { container } = render(<Harness />);
    fireEvent.change(select(container)!, { target: { value: OTHER } });
    await flush();

    const st = useCanvasStore.getState().rerun[ORIG]!;
    expect(st.status).toBe("failed");
    expect(st.reason).toBe(W.pipeline_error.message);
    expect(st.traceId).toBe(sent[0]!.headers["x-trace-id"]);
    expect(useCanvasStore.getState().currentArtifactId).toBe(ORIG);
  });

  it("a stream that closes with no stream_end: failed, and the card stays", async () => {
    await openOriginal();
    reply = { kind: "sse", events: [["route_decision", {}]] };
    const { container } = render(<Harness />);
    fireEvent.change(select(container)!, { target: { value: OTHER } });
    await flush();

    const st = useCanvasStore.getState().rerun[ORIG]!;
    expect(st.status).toBe("failed");
    // the stream was READ and ended short, not refused at the open
    expect(st.reason).toBe("the re-run stream closed before it ended");
    expect(useCanvasStore.getState().currentArtifactId).toBe(ORIG);
  });
});

describe("menu settings only", () => {
  it("a search-kind setting (COMPOSED: the producer serves no `search` in this slice) is shown with the note, and offers no input", async () => {
    const b = W.body_of_original;
    const searchParam = { name: "p_who", label: "Who", kind: "one", value: "w-1", value_label: "Who one", source: "default", search: true };
    await openOriginal({ ...b, controls: { ...b.controls, params: [...b.controls.params, searchParam] } });
    const { container } = render(<Harness />);

    const note = container.querySelector('[data-rerun-menu-only="p_who"]');
    expect(note?.textContent).toBe(MENU_ONLY_NOTE);
    expect(container.querySelector('[data-search-input="p_who"]')).toBeNull();
    expect(container.querySelector('[data-slot="p_who"]')?.textContent).toContain("Who one");
    // control: the menu setting beside it is still a live select, and carries no note
    expect(select(container)).not.toBeNull();
    expect(container.querySelector(`[data-rerun-menu-only="${PARAM.name}"]`)).toBeNull();
  });
});

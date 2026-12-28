/**
 * The live settings of one answer (`answerControls` flag), through the real HowThisWasRead panel
 * and the real AnswerBody gate, a fake transport, and a fake body route. Fixtures are COMPOSED
 * (`src/lib/answerControls.fixtures.ts`); every expectation is read from them or from a literal in
 * the test, never from the code under test.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import type { Artifact } from "@/api/types";
import type { RouteDecision } from "@/api/generated/bff";

vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), fetchAnswerBody: vi.fn() }));
vi.mock("@/components/registry/SemanticInterpreter", () => ({
  SemanticInterpreter: (props: Record<string, unknown>) => <span data-result>{`result:${String(props.artifactId)}`}</span>,
}));

import { HowThisWasRead } from "./HowThisWasRead";
import { AnswerBody } from "@/components/AgenticCanvas/AnswerBody";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useInterviewStore } from "@/store/useInterviewStore";
import { readControls, buildRerunBody, type RerunBody } from "@/lib/answerControls";
import { setRerunTransport, type RerunTransport } from "@/lib/rerunTransport";
import { fetchAnswerBody } from "@/api/client";
import { MAIN, MAIN_CONTROL_NAMES } from "@/lib/answerControls.fixtures";

type Reply = Awaited<ReturnType<RerunTransport["rerun"]>>;

const ROUTING = {
  about: { label: "Subject label", uri: "http://x/s#S", confidence: 0.9 },
  action: { label: "Action label", iri: "mesh:verb", confidence: 0.9, classify_called: true, candidate_count: 1 },
  handled_by: { engine_name: "e", provider: "e", endpoint_url: "http://e/x" },
} as unknown as RouteDecision;

let run = 0;
const idOf = (n: string) => `${n}-${run}`;
const A = () => idOf("ans-a");

const flush = () => act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); });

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

function seedCard(controlsRaw: unknown = { ...MAIN, of: A() }, intent: Record<string, unknown> = {}) {
  const a = {
    id: A(), status: "complete", question_text: "the question", summary: "", routing: ROUTING,
    rendered_output: { components: [] }, resolved_intent: intent, created_at: 1, watermark: 0,
  } as unknown as Artifact;
  const controls = readControls(controlsRaw);
  useCanvasStore.setState({
    artifacts: [a], currentArtifactId: A(), bodies: { [A()]: "loaded" }, rerun: {}, rerunOf: {},
    controls: controls ? { [A()]: controls } : {},
  });
}

/** The fake body route: every new answer is served with its own controls block. */
let bodyGate: Promise<void> | null = null;
let fetched: string[] = [];
function serveBodies() {
  vi.mocked(fetchAnswerBody).mockImplementation(async (id: string) => {
    fetched.push(id);
    if (bodyGate) await bodyGate;
    return { id, rendered_output: { components: [] }, routing: ROUTING, resolved_intent: {}, controls: { ...MAIN, of: id } };
  });
}

interface Fake {
  calls: RerunBody[];
  settle: Array<(r: Reply) => void>;
  searchArgs: unknown[][];
  searchReply: unknown[];
}
function wire(reply?: (body: RerunBody, n: number) => Reply): Fake {
  const f: Fake = { calls: [], settle: [], searchArgs: [], searchReply: [] };
  setRerunTransport({
    rerun: (body) => {
      f.calls.push(body);
      if (reply) return Promise.resolve(reply(body, f.calls.length - 1));
      return new Promise<Reply>((res) => f.settle.push(res));
    },
    searchValues: async (...args: unknown[]) => {
      f.searchArgs.push(args);
      return f.searchReply.shift();
    },
  });
  return f;
}

/** `end` is the data of the `final_payload` event, which precedes `stream_end`. */
const end = (id: string, outcome?: string, extra: Record<string, unknown> = {}): Reply => ({
  kind: "end", end: { id, rerun_of: A(), ...(outcome === undefined ? {} : { outcome }), ...extra },
});

const sel = (c: ParentNode, name: string) => c.querySelector(`select[data-control="${name}"]`) as HTMLSelectElement | null;
const change = (c: ParentNode, name: string, value: string) => fireEvent.change(sel(c, name)!, { target: { value } });
const frame = (c: ParentNode) => c.querySelector("div[data-rerun-status]") as HTMLElement | null;
const settings = (c: ParentNode) => c.querySelector("[data-settings]") as HTMLElement;
const current = () => useCanvasStore.getState().currentArtifactId;

beforeEach(() => {
  run++;
  fetched = [];
  bodyGate = null;
  window.localStorage.setItem("cortex.answerControls", "1");
  useInterviewStore.setState({ groundingDisplayMode: "plain", isProcessing: false });
  serveBodies();
});
afterEach(() => {
  cleanup();
  setRerunTransport(null);
  window.localStorage.removeItem("cortex.answerControls");
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null, controls: {}, rerun: {}, rerunOf: {} });
});

describe("1. THE SEAL: cortex sends back only values the server offered", () => {
  it("every recorded binding is in the offered set computed from the fixture; a forged value sends nothing", async () => {
    seedCard();
    const f = wire((_b, n) => end(idOf(`n${n}`), "value_refused"));
    const { container } = render(<Harness />);

    // The offered sets, computed HERE from the fixture and the fake search's answer.
    const searchServes = [{ value: "s-2", label: "Searched two" }];
    f.searchReply.push({ values: searchServes });
    const offered: Record<string, Set<string>> = {
      p_one: new Set([...MAIN.params[0]!.options!.map((o) => o.value), String(MAIN.params[0]!.value)]),
      p_search: new Set([String(MAIN.params[1]!.value), ...searchServes.map((v) => v.value)]),
    };

    // Every option of the select param. The served value is the select's current value, so choosing
    // it is not a change; the others are.
    for (const o of MAIN.params[0]!.options!) {
      if (o.value === MAIN.params[0]!.value) continue;
      change(container, "p_one", o.value);
      await flush();
    }
    // And a value found through the search.
    fireEvent.change(container.querySelector('[data-search-input="p_search"]')!, { target: { value: "two" } });
    await flush();
    fireEvent.click(container.querySelector('[data-search-pick="s-2"]')!);
    await flush();

    expect(f.calls.length).toBe(3);
    for (const body of f.calls) {
      for (const [name, v] of Object.entries(body.bindings)) expect(offered[name]!.has(v), `${name}=${v} was not offered`).toBe(true);
      // Cardinality: exactly the control-drawn names, never the text-drawn p_many.
      expect(Object.keys(body.bindings).sort()).toEqual([...MAIN_CONTROL_NAMES].sort());
      expect(Object.keys(body).sort()).toEqual(["bindings", "of"]);
      // No `filters` key: left out keeps the stored filters, `[]` would clear them, and step 2 draws no filter.
      for (const k of ["filters", "measure", "verb"]) expect(k in body).toBe(false);
    }

    // A forged change event, and a direct call, with a value nobody offered: nothing recorded.
    const before = f.calls.length;
    change(container, "p_one", "v-forged");
    await flush();
    expect(f.calls.length).toBe(before);
    expect(buildRerunBody(readControls({ ...MAIN, of: A() })!, { p_one: "v-forged" }, {})).toBeNull();

    // Control: an offered value sends exactly one body.
    change(container, "p_one", "v-c");
    await flush();
    expect(f.calls.length).toBe(before + 1);
    expect(f.calls[before]!.bindings.p_one).toBe("v-c");
  });
});

describe("2. a change sends at once", () => {
  it("one change is exactly one transport call, with no button to press", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    expect(settings(container).querySelectorAll("button").length).toBe(0);
    change(container, "p_one", "v-b");
    await flush();
    expect(f.calls.length).toBe(1);
    expect(settings(container).textContent!.toLowerCase()).not.toContain("apply");
  });
});

describe("3. last change wins", () => {
  it("B resolves first, then the late A: only B's answer is drawn and the card is B's", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b"); // A
    await flush();
    change(container, "p_one", "v-c"); // B
    await flush();
    expect(f.calls.length).toBe(2);

    f.settle[1]!(end(idOf("ans-B"), "applied"));
    await waitFor(() => expect(current()).toBe(idOf("ans-B")));
    f.settle[0]!(end(idOf("ans-A"), "applied"));
    await flush();

    expect(current()).toBe(idOf("ans-B"));
    expect(container.textContent).toContain(`result:${idOf("ans-B")}`);
    expect(container.textContent).not.toContain(`result:${idOf("ans-A")}`);
    expect(useCanvasStore.getState().artifacts.some((a) => a.id === idOf("ans-A"))).toBe(false);
    expect(idOf("ans-A") in useCanvasStore.getState().rerun).toBe(false);
    expect(fetched).not.toContain(idOf("ans-A"));
  });
  it("control: A alone is drawn when there is no B", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await flush();
    f.settle[0]!(end(idOf("ans-A"), "applied"));
    await waitFor(() => expect(current()).toBe(idOf("ans-A")));
    expect(container.textContent).toContain(`result:${idOf("ans-A")}`);
  });
});

describe("4. while updating, the old result stays", () => {
  it("is dimmed with updating…, and is replaced only once the new body has landed", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    expect(container.textContent).toContain(`result:${A()}`);
    change(container, "p_one", "v-b");
    await flush();
    expect(container.textContent).toContain(`result:${A()}`);
    expect(frame(container)!.getAttribute("data-rerun-status")).toBe("updating");
    expect(frame(container)!.className).toContain("opacity-50");
    expect(settings(container).querySelector('[data-rerun-status="updating"]')!.textContent).toBe("updating…");

    let release!: () => void;
    bodyGate = new Promise<void>((r) => (release = r));
    f.settle[0]!(end(idOf("ans-N"), "applied"));
    await flush();
    // The stream has ended but the body has not landed: the old result is still the one drawn.
    expect(fetched).toContain(idOf("ans-N"));
    expect(container.textContent).toContain(`result:${A()}`);
    expect(container.textContent).not.toContain(`result:${idOf("ans-N")}`);
    expect(current()).toBe(A());

    release();
    await waitFor(() => expect(container.textContent).toContain(`result:${idOf("ans-N")}`));
    expect(container.textContent).not.toContain(`result:${A()}`);
    expect(frame(container)!.getAttribute("data-rerun-status")).toBe("idle");
    expect(frame(container)!.className).not.toContain("opacity-50");
  });
});

describe("5. a refused value", () => {
  const cases: Array<[string, Reply, string | null]> = [
    ["value_refused with the server's reason", end("x", "value_refused", { reason: "not available to you" }), "not available to you"],
    ["an unknown outcome", end("x", "something_new"), null],
    ["a missing outcome", end("x"), null],
  ];
  it.each(cases)("%s: reason beside the control, control back at what ran, old result kept", async (_n, reply, reason) => {
    seedCard();
    wire(() => reply);
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(container.textContent).toContain("still showing the previous settings"));
    expect(sel(container, "p_one")!.value).toBe("v-a");
    expect(container.textContent).toContain(`result:${A()}`);
    expect(current()).toBe(A());
    expect(frame(container)!.getAttribute("data-rerun-status")).toBe("value_refused");
    const shown = container.querySelector('[data-slot="p_one"] [data-refused-reason]');
    if (reason) expect(shown!.getAttribute("data-refused-reason")).toBe(reason);
    else expect(shown).toBeNull();
  });
});

describe("6. measure_refused", () => {
  it("dims the old result and says not applied, with the reason", async () => {
    seedCard();
    wire(() => end("x", "measure_refused", { reason: "the measure changed" }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(frame(container)!.getAttribute("data-rerun-status")).toBe("measure_refused"));
    expect(container.textContent).toContain(`result:${A()}`);
    expect(frame(container)!.className).toContain("opacity-50");
    expect(container.querySelector("[data-rerun-not-applied]")!.textContent).toBe("not applied: the measure changed");
    expect(current()).toBe(A());
  });
});

describe("7. refusals before the stream", () => {
  it("404: can't be changed from here, with the server's reason, no select, and not 'deleted' or 'not permitted'", async () => {
    seedCard();
    wire(() => ({ kind: "refused", status: 404, body: { detail: "no such answer" } }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(container.querySelector("[data-rerun-readonly]")).not.toBeNull());
    expect(container.querySelector("[data-rerun-readonly]")!.textContent).toBe("This answer can't be changed from here. no such answer");
    expect(container.querySelector("select")).toBeNull();
    expect(container.textContent!.toLowerCase()).not.toContain("deleted");
    expect(container.textContent!.toLowerCase()).not.toContain("not permitted");
  });
  it("409: read-only, with the server's reason", async () => {
    seedCard();
    wire(() => ({ kind: "refused", status: 409, body: { detail: { cause: "rerun_not_newest", newest: "ans-z", message: "a newer answer exists" } } }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(container.querySelector("[data-rerun-readonly]")).not.toBeNull());
    expect(container.querySelector("[data-rerun-readonly]")!.textContent).toBe("a newer answer exists");
    expect(container.querySelector("select")).toBeNull();
  });
  // The wire's 422 carries `cause` + `message` (producer _rerun_refusal); no `field`.
  it("422: back at what ran, with the reason; the select stays", async () => {
    seedCard();
    wire(() => ({ kind: "refused", status: 422, body: { detail: { cause: "rerun_body_refused", message: "a name the measure does not declare" } } }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(container.textContent).toContain("still showing the previous settings"));
    expect(sel(container, "p_one")!.value).toBe("v-a");
    expect(container.querySelector('[data-slot="p_one"] [data-refused-reason]')!.getAttribute("data-refused-reason")).toBe("a name the measure does not declare");
  });
});

describe("7b. rerun_off (the wire's {detail:{cause, message}})", () => {
  it.each([
    ["with the sentence", { cause: "rerun_off", message: "re-running an answer is not enabled" }, "re-running an answer is not enabled"],
    ["with no sentence, the code", { cause: "rerun_off" }, "rerun_off"],
  ])("422 %s: drawn, and nothing stays running", async (_n, detail, shown) => {
    seedCard();
    wire(() => ({ kind: "refused", status: 422, body: { detail } }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(frame(container)!.querySelector("[data-rerun-failed]")).not.toBeNull());
    await flush();
    expect(frame(container)!.getAttribute("data-rerun-status")).toBe("failed");
    expect(frame(container)!.querySelector("[data-rerun-failed-reason]")!.textContent).toBe(shown);
    expect(container.querySelector('[data-rerun-status="updating"]')).toBeNull();
    expect(useCanvasStore.getState().rerun[A()]?.status).toBe("failed");
    expect(useCanvasStore.getState().rerun[A()]?.pending).toBeUndefined();
    expect(sel(container, "p_one")!.value).toBe("v-a");
  });
});

describe("8. a failed re-run", () => {
  it("draws the failure card inside the card, with the trace id", async () => {
    seedCard();
    wire(() => ({ kind: "failed", traceId: "trace-abc123", message: "engine down" }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(frame(container)!.querySelector("[data-attempt-failed]")).not.toBeNull());
    expect(frame(container)!.querySelector("[data-rerun-failed]")!.textContent).toContain("trace trace-abc123");
    expect(container.textContent).toContain(`result:${A()}`);
  });
});

describe("8b. an outcome of failed", () => {
  it("draws the failure card (not a refusal), with the trace id the data carries", async () => {
    seedCard();
    wire(() => end("x", "failed", { trace_id: "trace-f1" }));
    const { container } = render(<Harness />);
    change(container, "p_one", "v-b");
    await waitFor(() => expect(frame(container)!.querySelector("[data-attempt-failed]")).not.toBeNull());
    expect(frame(container)!.getAttribute("data-rerun-status")).toBe("failed");
    expect(frame(container)!.querySelector("[data-rerun-failed]")!.textContent).toContain("trace trace-f1");
    expect(container.textContent).not.toContain("still showing the previous settings");
  });
});

describe("9. search", () => {
  const typeIn = async (c: ParentNode, q: string) => {
    fireEvent.change(c.querySelector('[data-search-input="p_search"]')!, { target: { value: q } });
    await flush();
  };
  it("'more…' is present iff next; a total in the body draws no count; no limit is passed", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    f.searchReply.push({ values: [{ value: "s-2", label: "Two" }], next: "cur-1", total: 9 });
    await typeIn(container, "t");
    expect(container.querySelector("[data-search-more]")).not.toBeNull();
    expect(settings(container).textContent).not.toMatch(/\b9\b/);

    f.searchReply.push({ values: [{ value: "s-3", label: "Three" }], total: 9 });
    fireEvent.click(container.querySelector("[data-search-more]")!);
    await flush();
    expect(container.querySelector("[data-search-more]")).toBeNull();
    expect([...container.querySelectorAll("[data-search-pick]")].map((e) => e.getAttribute("data-search-pick"))).toEqual(["s-2", "s-3"]);
    expect(settings(container).textContent).not.toMatch(/\b9\b/);

    // The second call carried the cursor; none carried a limit.
    expect(f.searchArgs.map((a) => a[3])).toEqual([null, "cur-1"]);
    for (const a of f.searchArgs) {
      expect(a.length).toBe(5);
      expect(JSON.stringify(a.slice(0, 4))).not.toContain("limit");
    }
  });
  it("a page with no next draws no 'more…'", async () => {
    seedCard();
    const f = wire();
    const { container } = render(<Harness />);
    f.searchReply.push({ values: [{ value: "s-2", label: "Two" }] });
    await typeIn(container, "t");
    expect(container.querySelector("[data-search-more]")).toBeNull();
  });
});

describe("10. inert unless the flag, a transport and controls are all there", () => {
  const INTENT = { settings: { p_one: { value: "v-a", source: "spoken", value_label: "Value A" } } };
  const panel = () => {
    const { container, unmount } = render(<HowThisWasRead />);
    const html = settings(container).innerHTML;
    unmount();
    return html;
  };
  it("flag off, transport null, or no controls: the Settings markup equals the render with the feature absent", () => {
    window.localStorage.removeItem("cortex.answerControls");
    seedCard(null, INTENT);
    const absent = panel();
    expect(absent).toContain('data-slot="p_one"');

    // flag off, transport and controls present
    seedCard(undefined, INTENT);
    wire();
    expect(panel()).toBe(absent);

    // flag on, no transport
    window.localStorage.setItem("cortex.answerControls", "1");
    setRerunTransport(null);
    expect(panel()).toBe(absent);

    // flag on, transport, no controls
    seedCard(null, INTENT);
    wire();
    expect(panel()).toBe(absent);

    // control: all three present, and the markup is NOT the same
    seedCard(undefined, INTENT);
    expect(panel()).not.toBe(absent);
  });
});

describe("Subject and Action carried", () => {
  it("a re-run's answer says so on both rows; one that is not a re-run does not", () => {
    seedCard();
    wire();
    const { container, unmount } = render(<HowThisWasRead />);
    expect(container.querySelectorAll("[data-carried]").length).toBe(0);
    unmount();
    useCanvasStore.setState({ rerunOf: { [A()]: "ans-earlier" } });
    const r = render(<HowThisWasRead />);
    expect([...r.container.querySelectorAll("[data-carried]")].map((e) => e.textContent)).toEqual([
      "– not chosen again: same question",
      "– not chosen again: same question",
    ]);
  });
});

describe("rerun not allowed, and a value no longer offered", () => {
  it("a sentence in place of controls", () => {
    seedCard({ ...MAIN, of: A(), rerun: "The measure changed since this answer." });
    wire();
    const { container } = render(<HowThisWasRead />);
    expect(container.querySelector("[data-rerun-not-allowed]")!.textContent).toBe("The measure changed since this answer.");
    expect(container.querySelector("select")).toBeNull();
  });
  it("a served value not among the options is shown and marked", () => {
    seedCard({
      of: A(), measure: "verb-x", measure_version: "1", rerun: "allowed",
      params: [{ name: "p_one", label: "Param one", kind: "one", value: "v-gone", options: [{ value: "v-a", label: "Value A" }] }],
    });
    wire();
    const { container } = render(<HowThisWasRead />);
    const s = sel(container, "p_one")!;
    expect(s.hasAttribute("data-not-offered")).toBe(true);
    expect(s.value).toBe("v-gone");
    expect(s.textContent).toContain("no longer offered");
  });
});

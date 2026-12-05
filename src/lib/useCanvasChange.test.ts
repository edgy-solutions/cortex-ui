/**
 * The canvas-change controller: one admission per change, per-card results as they land, the
 * bounded wait, and the outcomes. Fake transport, fake body route, fake timers. Fixtures are
 * COMPOSED (`canvasSettings.fixtures.ts`); expectations are literals or read from the fixtures.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Artifact, RouteDecision } from "@/api/types";

vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), fetchAnswerBody: vi.fn() }));

import { fetchAnswerBody } from "@/api/client";
import { useCanvasStore } from "@/store/useCanvasStore";
import { readControls } from "@/lib/answerControls";
import { canvasCardKey } from "@/lib/canvasSettings";
import { setCanvasTransport, type CanvasAdmission, type CanvasChangeRequest, type CanvasTransport } from "@/lib/canvasTransport";
import { __resetCanvasChangeForTests, requestCanvasChange, startCanvasResults, stopCanvasWork } from "@/lib/useCanvasChange";
import { c1, c2, c6, REF_A } from "@/lib/canvasSettings.fixtures";

const ROUTING = {
  about: { label: "S", uri: "http://x/s#S", confidence: 0.9 },
  action: { label: "A", iri: "mesh:verb", confidence: 0.9, classify_called: true, candidate_count: 1 },
  handled_by: { engine_name: "e", provider: "e", endpoint_url: "http://e/x" },
} as unknown as RouteDecision;

const st = () => useCanvasStore.getState();
let n = 0;
let cv = "";
const cards = () => [c1(), c2(), c6()];
const IDS = ["c1", "c2", "c6"];
const change = (value: string) => ({ referent: REF_A, kind: "one", value });

let calls: CanvasChangeRequest[] = [];
let reply: (req: CanvasChangeRequest) => CanvasAdmission | Promise<CanvasAdmission>;
let push: ((r: { canvasId: string; settingVersion: number; ofAnswerId: string; end: unknown }) => void) | null = null;

const admit = (version: number, entries: Partial<Record<string, object>> = {}): CanvasAdmission => ({
  kind: "admitted",
  settingVersion: version,
  entries: IDS.map((id) => ({ answerId: id, admitted: true, newAnswerId: `new-${id}-${version}`, deadlineMs: 20000, traceId: `t-${id}`, ...(entries[id] ?? {}) })),
});

function seed() {
  useCanvasStore.setState({
    artifacts: cards().map((c) => c.artifact as unknown as Artifact),
    controls: Object.fromEntries(cards().map((c) => [c.id, readControls(c.controls)!])),
    bodies: Object.fromEntries(IDS.map((i) => [i, "loaded" as const])),
    canvasSettings: {}, canvasCard: {}, canvasRun: {}, canvasIdOf: {}, rerunOf: {},
  });
}

const body = (id: string, of: string, outcome?: string) => ({
  id, rendered_output: { components: [] }, routing: ROUTING, resolved_intent: {}, rerun_of: of, ...(outcome ? { outcome } : {}),
});

let reads: string[] = [];
let served: Record<string, unknown> = {};
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };
const settleMicro = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const card = (id: string) => st().canvasCard[canvasCardKey(cv, id)];

function setVisible(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  cv = `cv-${++n}`;
  seed();
  calls = [];
  reads = [];
  served = {};
  push = null;
  reply = () => admit(1);
  const t: CanvasTransport = {
    read: async () => null,
    change: async (req) => { calls.push(req); return reply(req); },
    onResult: (cb) => { push = cb; return () => { push = null; }; },
  };
  setCanvasTransport(t);
  vi.mocked(fetchAnswerBody).mockImplementation(async (id: string) => {
    reads.push(id);
    const v = served[id];
    if (v instanceof Error) throw v;
    return (v ?? body(id, "x")) as never;
  });
  setVisible("visible");
});

afterEach(() => {
  __resetCanvasChangeForTests();
  setCanvasTransport(null);
  vi.useRealTimers();
});

describe("one admission per change", () => {
  it("sends exactly one call carrying the whole set, the version and every card once", async () => {
    st().setCanvasSettings(cv, { settings: [{ referent: "urn:test:class/B", kind: "one", value: "a1" }], settingVersion: 5 });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.answerIds).toEqual(IDS);
    expect(calls[0]!.settingVersion).toBe(5);
    expect(calls[0]!.settings).toEqual([{ referent: "urn:test:class/B", kind: "one", value: "a1" }, change("a3")]);
  });
  it("sends nothing for a value the intersection does not offer", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a1") });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a4") });
    expect(calls).toHaveLength(0);
  });
  it("marks every card updating on admission", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    for (const id of IDS) expect(card(id)?.status).toBe("updating");
    expect(card("c1")?.shown[0]?.valueLabel).toBe("Alpha three");
  });
});

describe("results land per card", () => {
  it("draws each card as its own result arrives, in whatever order", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    served["new-c6-1"] = body("new-c6-1", "c6", "applied");
    await tick(1000);
    expect(st().canvasIdOf["new-c6-1"]).toBe(cv);
    expect(card("c6")).toBeUndefined();
    expect(card("c1")?.status).toBe("updating");
    expect(card("c2")?.status).toBe("updating");
    served["new-c1-1"] = body("new-c1-1", "c1", "applied");
    await tick(2000);
    expect(st().canvasIdOf["new-c1-1"]).toBe(cv);
    expect(card("c2")?.status).toBe("updating");
  });
  it("a pushed result draws too, and counts once", async () => {
    startCanvasResults();
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    served["new-c2-1"] = body("new-c2-1", "c2", "applied");
    push!({ canvasId: cv, settingVersion: 1, ofAnswerId: "c2", end: { id: "new-c2-1", rerun_of: "c2", outcome: "applied" } });
    await settleMicro();
    await tick(1000);
    expect(st().canvasRun[cv]!.landed["c2"]).toBe("applied");
    expect(Object.keys(st().canvasIdOf).filter((k) => k.startsWith("new-c2"))).toEqual(["new-c2-1"]);
  });
  it("a card moves only once its body landed", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    startCanvasResults();
    served["new-c1-1"] = Object.assign(new Error("body route down"), { response: { status: 500 } });
    push!({ canvasId: cv, settingVersion: 1, ofAnswerId: "c1", end: { id: "new-c1-1", rerun_of: "c1", outcome: "applied" } });
    await settleMicro();
    expect(st().canvasIdOf["new-c1-1"]).toBeUndefined();
    expect(card("c1")?.status).toBe("failed");
  });
});

describe("a newer change wins", () => {
  it("discards a result of an older change after a newer one was admitted", async () => {
    startCanvasResults();
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    reply = () => admit(2);
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a2") });
    expect(st().canvasSettings[cv]!.latestAdmitted).toBe(2);
    served["new-c1-1"] = body("new-c1-1", "c1", "applied");
    push!({ canvasId: cv, settingVersion: 1, ofAnswerId: "c1", end: { id: "new-c1-1", rerun_of: "c1", outcome: "applied" } });
    await settleMicro();
    expect(st().canvasIdOf["new-c1-1"]).toBeUndefined();
    expect(card("c1")?.version).toBe(2);
    expect(card("c1")?.status).toBe("updating");
  });
  it("cancels the older polls", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    reply = () => admit(2);
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a2") });
    await tick(1000);
    expect(reads.every((id) => id.endsWith("-2"))).toBe(true);
    expect(reads).toHaveLength(3);
  });
  it("an older admission arriving late is not drawn", async () => {
    reply = () => admit(3);
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    reply = () => admit(2);
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a2") });
    expect(st().canvasSettings[cv]!.latestAdmitted).toBe(3);
  });
});

describe("outcomes", () => {
  const land = async (outcome: string | undefined, extra: object = {}) => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    served["new-c1-1"] = { ...body("new-c1-1", "c1", outcome), ...extra };
    await tick(1000);
  };
  it("value_refused hides the figures and carries the sentence", async () => {
    await land("value_refused", { reason: "No such value for this card." });
    expect(card("c1")).toMatchObject({ status: "value_refused", reason: "No such value for this card." });
    expect(st().canvasIdOf["new-c1-1"]).toBeUndefined();
  });
  it("measure_refused keeps its shown values and the reason", async () => {
    await land("measure_refused", { reason: "The measure moved on." });
    expect(card("c1")).toMatchObject({ status: "measure_refused", reason: "The measure moved on." });
    expect(card("c1")!.shown[0]).toMatchObject({ valueLabel: "Alpha three", computedWith: "Alpha one" });
  });
  it("failed is a failure with its trace id", async () => {
    await land("failed", { reason: "It broke." });
    expect(card("c1")).toMatchObject({ status: "failed", traceId: "t-c1" });
  });
  it("an outcome nobody knows is a value_refused", async () => {
    await land("novel");
    expect(card("c1")?.status).toBe("value_refused");
  });
  it("a refusal at admission is drawn without a wait", async () => {
    reply = () => admit(1, { c2: { admitted: false, newAnswerId: undefined, outcome: "value_refused", reason: "Not for this card." } });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    await settleMicro();
    expect(card("c2")).toMatchObject({ status: "value_refused", reason: "Not for this card." });
    expect(reads).toHaveLength(0);
  });
  it("a refusal with no outcome at all is a value_refused", async () => {
    reply = () => admit(1, { c2: { admitted: false, newAnswerId: undefined } });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    await settleMicro();
    expect(card("c2")?.status).toBe("value_refused");
  });
});

describe("the bounded wait", () => {
  it("reads at 1s, +2s, then every 4s, one card one read", async () => {
    reply = () => admit(1, { c2: { admitted: false, newAnswerId: undefined, outcome: "failed" }, c6: { admitted: false, newAnswerId: undefined, outcome: "failed" } });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    const at = async (ms: number) => { await tick(ms); return reads.length; };
    expect(await at(999)).toBe(0);
    expect(await at(1)).toBe(1);
    expect(await at(1999)).toBe(1);
    expect(await at(1)).toBe(2);
    expect(await at(3999)).toBe(2);
    expect(await at(1)).toBe(3);
    expect(await at(4000)).toBe(4);
  });
  it("reads nothing while the tab is hidden, and once on becoming visible", async () => {
    setVisible("hidden");
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    await tick(15000);
    expect(reads).toHaveLength(0);
    setVisible("visible");
    await settleMicro();
    expect(reads).toHaveLength(3);
  });
  it("at the server's limit plus grace the card is a failure with the sentence and no updating", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    await tick(20000 + 30000 - 1);
    expect(card("c1")?.status).toBe("updating");
    await tick(1);
    expect(card("c1")).toMatchObject({ status: "failed", reason: "No result arrived before the server's limit (0:20).", traceId: "t-c1" });
  });
  it("with no server limit it waits 10:00 and says so", async () => {
    reply = () => admit(1, { c1: { deadlineMs: null } });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    await tick(10 * 60 * 1000 - 1);
    expect(card("c1")?.status).toBe("updating");
    await tick(1);
    expect(card("c1")).toMatchObject({ status: "failed", reason: "cortex stopped waiting after 10:00; the server named no limit." });
  });
  it("a 404 stops the poll and says the answer cannot be changed from here", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    served["new-c1-1"] = Object.assign(new Error("nf"), { response: { status: 404 } });
    await tick(1000);
    expect(card("c1")?.status).toBe("readonly");
    expect(card("c1")?.reason).toMatch(/can't be changed from here/);
    const before = reads.filter((r) => r === "new-c1-1").length;
    await tick(20000);
    expect(reads.filter((r) => r === "new-c1-1")).toHaveLength(before);
  });
  it("a bar leaving stops the reads", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    stopCanvasWork(cv);
    await tick(15000);
    expect(reads).toHaveLength(0);
  });
});

describe("conflict, refusal, failure", () => {
  it("a 409 redraws from the current set and marks nothing updating", async () => {
    reply = () => ({ kind: "conflict", current: { settings: [change("a2")], settingVersion: 9 } });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    expect(st().canvasSettings[cv]).toMatchObject({ settings: [change("a2")], settingVersion: 9 });
    expect(card("c1")).toBeUndefined();
  });
  it("a refused request shows its reason and marks nothing updating", async () => {
    reply = () => ({ kind: "refused", status: 422, reason: "Nope." });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    expect(st().canvasRun[cv]?.error).toBe("Nope.");
    expect(card("c1")).toBeUndefined();
  });
  it("a thrown transport is an error, not a hang", async () => {
    reply = () => { throw new Error("down"); };
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS], change: change("a3") });
    expect(st().canvasRun[cv]?.error).toBe("down");
  });
});

describe("a card joining a canvas with set settings", () => {
  it("is one call with the whole set and every card, no change of its own", async () => {
    st().setCanvasSettings(cv, { settings: [change("a2")], settingVersion: 2 });
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.settings).toEqual([change("a2")]);
    expect(calls[0]!.answerIds).toEqual(IDS);
  });
  it("with nothing set sends nothing", async () => {
    await requestCanvasChange({ canvasId: cv, cardIds: [...IDS] });
    expect(calls).toHaveLength(0);
  });
});

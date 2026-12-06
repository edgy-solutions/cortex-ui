/**
 * The canvas-change controller (17.8.1): one setting per change, the served body stored, heads drawn
 * once loaded, the bounded re-read and the deadline. Fake transport, fake body loader, fake timers.
 * Fixtures are COMPOSED (`canvasSettings.fixtures.ts`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Artifact } from "@/api/types";

const loaders = new Map<string, () => void>();
const ensureBodyMock = vi.fn((id: string) => new Promise<void>((r) => loaders.set(id, r)));
vi.mock("@/lib/answersPaging", () => ({ ensureBody: (id: string) => ensureBodyMock(id) }));

import { useCanvasStore } from "@/store/useCanvasStore";
import { canvasCardKey, CANVAS_WAIT_FALLBACK_MS, CANVAS_WAIT_GRACE_MS } from "@/lib/canvasSettings";
import { readCanvasState, setCanvasTransport, type CanvasChangeRequest, type CanvasReply, type CanvasState, type CanvasTransport } from "@/lib/canvasTransport";
import { applyCanvasState, rerunCanvasCard, requestCanvasChange, __resetCanvasChangeForTests } from "@/lib/useCanvasChange";
import { REF_A, REF_B, servedCard, servedCase, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

const st = () => useCanvasStore.getState();
let n = 0;
let cv = "";
let calls: CanvasChangeRequest[] = [];
let readCount = 0;
let reply: (req: CanvasChangeRequest) => CanvasReply | Promise<CanvasReply>;
let readWith: (i: number) => CanvasState | null;

const S = (p: Record<string, unknown> = {}): CanvasState => readCanvasState(servedState(p))!;
const idle = (p: Record<string, unknown> = {}) => S({ cards: [servedCard({ item_id: "i1", head: "i1" })], ...p });
const pendingState = (version = 1, deadline: number | null = 100000, pending = "p1") =>
  S({ setting_version: version, cards: [servedCard({ item_id: "i1", head: "i1", pending, deadline_ms: deadline, outcome: undefined })] });
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const A = (value: string) => ({ referent: REF_A, kind: "one", value });

function setVisible(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  cv = `cv-${++n}`;
  loaders.clear();
  ensureBodyMock.mockClear();
  useCanvasStore.setState({
    artifacts: [{ id: "i1", question_text: "q i1", summary: "", status: "complete", rendered_output: { components: [] } } as unknown as Artifact],
    bodies: { i1: "loaded" },
    controls: {},
    rerunOf: {},
    canvasState: {}, canvasDrawn: {}, canvasExpired: {}, canvasError: {},
  });
  calls = [];
  readCount = 0;
  reply = () => ({ kind: "state", state: idle({ setting_version: 2 }) });
  readWith = () => null;
  const t: CanvasTransport = {
    read: async () => { readCount++; return readWith(readCount); },
    change: async (req) => { calls.push(req); return reply(req); },
  };
  setCanvasTransport(t);
});
afterEach(() => {
  __resetCanvasChangeForTests();
  setCanvasTransport(null);
  setVisible("visible");
  vi.useRealTimers();
});

describe("a change", () => {
  it("is ONE call that names the canvas, the version and one setting, and no cards", async () => {
    applyCanvasState(cv, idle({ setting_version: 3 }));
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ canvasId: cv, settingVersion: 3, setting: { referent: REF_A, kind: "one", value: "a2" } });
    expect(Object.keys(calls[0]!).sort()).toEqual(["canvasId", "setting", "settingVersion"]);
    expect(Object.keys(calls[0]!.setting).sort()).toEqual(["kind", "referent", "value"]);
  });
  it("sends nothing for a value not offered, an unknown setting, a different kind, no stored body or no transport", async () => {
    applyCanvasState(cv, idle());
    await requestCanvasChange({ canvasId: cv, setting: A("zz") });
    await requestCanvasChange({ canvasId: cv, setting: { referent: "urn:x:none", kind: "one", value: "a2" } });
    await requestCanvasChange({ canvasId: cv, setting: { referent: REF_A, kind: "many", value: "a2" } });
    await requestCanvasChange({ canvasId: "no-body", setting: A("a2") });
    setCanvasTransport(null);
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(calls).toEqual([]);
  });
  it("a re-run at the current value, which is not offered, sends ONE call; a plain change to it sends none", async () => {
    applyCanvasState(cv, idle({ settings: [servedSetting({ value: "a1", offered: [{ value: "a2", label: "Two" }] })] }));
    await requestCanvasChange({ canvasId: cv, setting: A("a1") });
    expect(calls).toHaveLength(0);
    await requestCanvasChange({ canvasId: cv, setting: A("a1"), rerun: true });
    expect(calls).toHaveLength(1);
    await requestCanvasChange({ canvasId: cv, setting: A("zz"), rerun: true });
    expect(calls).toHaveLength(1);
  });
  it("a state reply is stored and clears the error", async () => {
    applyCanvasState(cv, idle());
    st().setCanvasError(cv, "old");
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(st().canvasState[cv]!.settingVersion).toBe(2);
    expect(st().canvasError[cv]).toBeUndefined();
  });
  it("a conflict reply is stored with NO read call", async () => {
    applyCanvasState(cv, idle());
    reply = () => ({ kind: "conflict", state: idle({ setting_version: 9 }) });
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(st().canvasState[cv]!.settingVersion).toBe(9);
    expect(readCount).toBe(0);
  });
  it("a refusal and a thrown error set the canvas error", async () => {
    applyCanvasState(cv, idle());
    reply = () => ({ kind: "refused", status: 403, reason: "Not yours." });
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(st().canvasError[cv]).toBe("Not yours.");
    reply = () => ({ kind: "refused", status: 403, reason: "" });
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(st().canvasError[cv]).toBe("The change was refused.");
    reply = () => { throw new Error("boom"); };
    await requestCanvasChange({ canvasId: cv, setting: A("a2") });
    expect(st().canvasError[cv]).toBe("boom");
    expect(st().canvasState[cv]!.settingVersion).toBe(1);
  });
});

describe("applyCanvasState", () => {
  it("an older version never overwrites a newer one; an equal version does", () => {
    applyCanvasState(cv, idle({ setting_version: 5 }));
    applyCanvasState(cv, idle({ setting_version: 4, settings: [] }));
    expect(st().canvasState[cv]!.settingVersion).toBe(5);
    expect(st().canvasState[cv]!.settings).toHaveLength(1);
    applyCanvasState(cv, idle({ setting_version: 5, settings: [] }));
    expect(st().canvasState[cv]!.settings).toHaveLength(0);
    applyCanvasState(cv, idle({ setting_version: 6 }));
    expect(st().canvasState[cv]!.settingVersion).toBe(6);
  });
});

describe("the re-read while a card is pending", () => {
  it("reads at 1000, then 2000 later, then every 4000, and stops once nothing is pending", async () => {
    readWith = (i) => (i < 3 ? pendingState() : idle());
    applyCanvasState(cv, pendingState());
    await tick(999);
    expect(readCount).toBe(0);
    await tick(1);
    expect(readCount).toBe(1);
    await tick(1999);
    expect(readCount).toBe(1);
    await tick(1);
    expect(readCount).toBe(2);
    await tick(3999);
    expect(readCount).toBe(2);
    await tick(1);
    expect(readCount).toBe(3);
    await tick(60000);
    expect(readCount).toBe(3);
  });
  it("a read that returns null or throws keeps the schedule", async () => {
    readWith = (i) => { if (i === 1) throw new Error("x"); return null; };
    applyCanvasState(cv, pendingState());
    await tick(1000);
    await tick(2000);
    await tick(4000);
    expect(readCount).toBe(3);
  });
  it("a hidden document reads nothing at the tick; becoming visible reads once", async () => {
    readWith = () => pendingState();
    setVisible("hidden");
    applyCanvasState(cv, pendingState());
    await tick(1000);
    await tick(10000);
    expect(readCount).toBe(0);
    setVisible("visible");
    await flush();
    expect(readCount).toBe(1);
  });
  it("no pending card: no read at all", async () => {
    applyCanvasState(cv, idle());
    await tick(30000);
    expect(readCount).toBe(0);
  });
});

describe("the deadline", () => {
  it("expires a pending card at its limit plus the grace, not before", async () => {
    applyCanvasState(cv, pendingState(1, 1000));
    await tick(1000 + CANVAS_WAIT_GRACE_MS - 1);
    expect(st().canvasExpired["p1"]).toBeUndefined();
    await tick(1);
    expect(st().canvasExpired["p1"]).toBe(true);
  });
  it("with no limit named it expires at the fallback", async () => {
    applyCanvasState(cv, pendingState(1, null));
    await tick(CANVAS_WAIT_FALLBACK_MS - 1);
    expect(st().canvasExpired["p1"]).toBeUndefined();
    await tick(1);
    expect(st().canvasExpired["p1"]).toBe(true);
  });
  it("the wait is measured from when the id was first seen, not from the latest body", async () => {
    applyCanvasState(cv, pendingState(1, 1000), 0);
    await tick(10000);
    applyCanvasState(cv, pendingState(1, 1000));
    await tick(CANVAS_WAIT_GRACE_MS + 1000 - 10000);
    expect(st().canvasExpired["p1"]).toBe(true);
  });
  it("once every pending id has expired the poll stops", async () => {
    readWith = () => pendingState(1, 1000);
    applyCanvasState(cv, pendingState(1, 1000));
    await tick(1000 + CANVAS_WAIT_GRACE_MS);
    expect(st().canvasExpired["p1"]).toBe(true);
    const seen = readCount;
    expect(seen).toBeGreaterThan(0);
    await tick(120000);
    expect(readCount).toBe(seen);
  });
});

describe("a card's head", () => {
  it("a new head not held gets a stub with the item's question, a body fetch, and is drawn only once loaded", async () => {
    applyCanvasState(cv, S({ cards: [servedCard({ item_id: "i1", head: "h2" })] }));
    const a = st().artifacts.find((x) => x.id === "h2")!;
    expect(a.question_text).toBe("q i1");
    expect(st().rerunOf["h2"]).toBe("i1");
    expect(ensureBodyMock).toHaveBeenCalledWith("h2");
    expect(st().canvasDrawn[canvasCardKey(cv, "i1")]).toBeUndefined();
    loaders.get("h2")!();
    await flush();
    // The body never arrived (not "loaded"): still not drawn.
    expect(st().canvasDrawn[canvasCardKey(cv, "i1")]).toBeUndefined();
    st().setBodyState("h2", "loaded");
    applyCanvasState(cv, S({ cards: [servedCard({ item_id: "i1", head: "h2" })] }));
    loaders.get("h2")!();
    await flush();
    expect(st().canvasDrawn[canvasCardKey(cv, "i1")]).toBe("h2");
  });
  it("is not drawn when a newer state names a different head before it loads", async () => {
    applyCanvasState(cv, S({ cards: [servedCard({ item_id: "i1", head: "h3" })] }));
    const first = loaders.get("h3")!;
    applyCanvasState(cv, S({ cards: [servedCard({ item_id: "i1", head: "h4" })] }));
    const second = loaders.get("h4")!;
    st().setBodyState("h3", "loaded");
    st().setBodyState("h4", "loaded");
    first();
    await flush();
    expect(st().canvasDrawn[canvasCardKey(cv, "i1")]).toBeUndefined();
    second();
    await flush();
    expect(st().canvasDrawn[canvasCardKey(cv, "i1")]).toBe("h4");
  });
  it("a head that is the item itself, not yet held, gets no stub: it is the slot's own answer, not a re-run of it", async () => {
    applyCanvasState(cv, S({ cards: [servedCard({ item_id: "i9", head: "i9" })] }));
    expect(st().artifacts.some((x) => x.id === "i9")).toBe(false);
    expect(st().rerunOf["i9"]).toBeUndefined();
    expect(ensureBodyMock).toHaveBeenCalledWith("i9");
  });
  it("a head already drawn is not fetched again", async () => {
    st().setCanvasDrawn(canvasCardKey(cv, "i1"), "i1");
    applyCanvasState(cv, idle());
    expect(ensureBodyMock).not.toHaveBeenCalled();
  });
});

describe("rerunCanvasCard", () => {
  it("sends the first parameter/filter case's setting, at its CURRENT value and the stored version", async () => {
    const sets = [servedSetting({ value: "a2", offered: [] }), servedSetting({ referent: REF_B, kind: "one", label: "Beta", value: "b1", value_label: "B one", offered: [] })];
    const cases = [servedCase({ applied_as: "unaffected", landed_on: null }), servedCase({ referent: REF_B, landed_on: "kk" })];
    applyCanvasState(cv, S({ setting_version: 7, settings: sets, cards: [servedCard({ item_id: "i1", head: "i1", outcome: undefined, cases })] }));
    await rerunCanvasCard(cv, "i1");
    expect(calls).toEqual([{ canvasId: cv, settingVersion: 7, setting: { referent: REF_B, kind: "one", value: "b1" } }]);
  });
  it("a case naming no set setting is skipped; the next qualifying case is used", async () => {
    const sets = [servedSetting({ value: "a2", offered: [] }), servedSetting({ referent: REF_B, kind: "one", value: "b1", offered: [] })];
    const cases = [servedCase({ referent: "urn:x:none", landed_on: "z" }), servedCase({ referent: REF_B, kind: "many", landed_on: "y" }), servedCase({ referent: REF_B, applied_as: "filter", landed_on: "dim" })];
    applyCanvasState(cv, S({ settings: sets, cards: [servedCard({ item_id: "i1", head: "i1", outcome: undefined, cases })] }));
    await rerunCanvasCard(cv, "i1");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.setting).toEqual({ referent: REF_B, kind: "one", value: "b1" });
  });
  it("with no parameter/filter case it falls to the first set setting in served order", async () => {
    const sets = [servedSetting({ value: null, value_label: null }), servedSetting({ referent: REF_B, value: "b1", offered: [] }), servedSetting({ referent: "urn:x:C", value: "c1", offered: [] })];
    applyCanvasState(cv, S({ settings: sets, cards: [servedCard({ item_id: "i1", head: "i1", outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null })] })] }));
    await rerunCanvasCard(cv, "i1");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.setting).toEqual({ referent: REF_B, kind: "one", value: "b1" });
  });
  it("with nothing set sends nothing", async () => {
    applyCanvasState(cv, S({ settings: [servedSetting({ value: null, value_label: null })], cards: [servedCard({ item_id: "i1", head: "i1", outcome: undefined })] }));
    await rerunCanvasCard(cv, "i1");
    await rerunCanvasCard("no-body", "i1");
    expect(calls).toEqual([]);
  });
});

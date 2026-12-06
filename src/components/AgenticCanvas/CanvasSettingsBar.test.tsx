/**
 * The canvas settings bar (`canvasSettings` flag), drawn from the body the SERVER serves (17.8.1),
 * with a fake transport. Fixtures are COMPOSED (`src/lib/canvasSettings.fixtures.ts`); expectations are
 * literals, never read from the code under test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("@/lib/answersPaging", () => ({ ensureBody: vi.fn().mockResolvedValue(undefined) }));

import { CanvasSettingsBar } from "./CanvasSettingsBar";
import { useCanvasStore } from "@/store/useCanvasStore";
import { NOT_OFFERED_SENTENCE } from "@/lib/canvasSettings";
import { readCanvasState, setCanvasTransport, type CanvasChangeRequest, type CanvasState } from "@/lib/canvasTransport";
import { __resetCanvasChangeForTests } from "@/lib/useCanvasChange";
import { REF_A, REF_B, servedCard, servedCase, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

let n = 0;
let cv = "";
let calls: CanvasChangeRequest[] = [];
let reads = 0;
const put = (p: Record<string, unknown> = {}) => useCanvasStore.setState({ canvasState: { [cv]: readCanvasState(servedState(p))! } });
const q = (c: Element | Document, sel: string) => c.querySelector(sel) as HTMLElement | null;
const qa = (c: Element | Document, sel: string) => [...c.querySelectorAll(sel)] as HTMLElement[];
const cards = [
  { id: "n-head", question: "Name of n", slot: "n" },
  { id: "m", question: "Name of m", slot: null },
];
const bar = (items: string[] = ["n", "m"]) => <CanvasSettingsBar canvasId={cv} cards={cards} itemIds={items} />;
const settleFake = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

beforeEach(() => {
  cv = `bar-${++n}`;
  calls = [];
  reads = 0;
  useCanvasStore.setState({ canvasState: {}, canvasDrawn: {}, canvasExpired: {}, canvasError: {} });
  setCanvasTransport({
    read: async (): Promise<CanvasState | null> => { reads++; return null; },
    change: async (req) => { calls.push(req); return { kind: "state", state: readCanvasState(servedState({ setting_version: req.settingVersion + 1 }))! }; },
  });
});
afterEach(() => {
  cleanup();
  __resetCanvasChangeForTests();
  setCanvasTransport(null);
  vi.useRealTimers();
});

describe("what the bar draws", () => {
  it("draws nothing with no body or no setting", () => {
    expect(render(bar()).container.firstChild).toBeNull();
    cleanup();
    put({ settings: [] });
    expect(render(bar()).container.firstChild).toBeNull();
  });
  it("draws the served settings in served order, each with its label (the referent when none)", () => {
    put({ settings: [servedSetting({ referent: REF_B, label: "Beta" }), servedSetting({ label: "" }), servedSetting({ referent: "urn:x:C", label: "Gamma" })] });
    const c = render(bar()).container;
    const got = qa(c, "[data-canvas-setting]").map((e) => e.textContent);
    expect(got[0]).toContain("Beta");
    expect(got[1]).toContain(REF_A);
    expect(got[2]).toContain("Gamma");
    expect(got).toHaveLength(3);
  });
  it("a select offers exactly the served labels, with the current value chosen", () => {
    put({ settings: [servedSetting({ value: "a2" })] });
    const sel = q(render(bar()).container, "select") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Alpha one", "Alpha two", "Alpha three"]);
    expect(sel.value).toBe("a2");
  });
  it("a null value shows a disabled 'varies' option, selected", () => {
    put({ settings: [servedSetting({ value: null, value_label: null })] });
    const sel = q(render(bar()).container, "select") as HTMLSelectElement;
    const first = sel.options[0]!;
    expect(first.textContent).toBe("varies");
    expect(first.disabled).toBe(true);
    expect(sel.value).toBe("");
  });
  it("a value that is not among the offered shows disabled, as its label", () => {
    put({ settings: [servedSetting({ value: "zz", value_label: "Zed" })] });
    const sel = q(render(bar()).container, "select") as HTMLSelectElement;
    const odd = [...sel.options].find((o) => o.value === "zz")!;
    expect(odd.textContent).toBe("Zed");
    expect(odd.disabled).toBe(true);
  });
  it("an empty offered list shows the value and the sentence for each not_offered code", () => {
    put({
      settings: [
        servedSetting({ referent: "urn:x:1", offered: [], not_offered: "options_not_read" }),
        servedSetting({ referent: "urn:x:2", offered: [], not_offered: "search" }),
        servedSetting({ referent: "urn:x:3", offered: [], not_offered: "no_shared_value", value: null, value_label: null }),
        servedSetting({ referent: "urn:x:4", offered: [] }),
      ],
    });
    const c = render(bar()).container;
    const said = qa(c, "[data-canvas-not-offered]").map((e) => e.textContent);
    expect(said).toEqual([NOT_OFFERED_SENTENCE.options_not_read, NOT_OFFERED_SENTENCE.search, NOT_OFFERED_SENTENCE.no_shared_value, "not offered"]);
    expect(qa(c, "[data-canvas-value]").map((e) => e.textContent)).toEqual(["Alpha one", "Alpha one", "varies", "Alpha one"]);
    expect(q(c, "select")).toBeNull();
  });
});

describe("a change", () => {
  it("choosing a value is exactly one transport.change naming that setting", async () => {
    put({ setting_version: 4 });
    const c = render(bar()).container;
    await act(async () => { fireEvent.change(q(c, "select")!, { target: { value: "a3" } }); });
    expect(calls).toEqual([{ canvasId: cv, settingVersion: 4, setting: { referent: REF_A, kind: "one", value: "a3" } }]);
  });
});

describe("progress and errors", () => {
  it("while a card runs: N of M updated, over the affected cards only", () => {
    put({
      cards: [
        servedCard({ item_id: "n", pending: "p", outcome: undefined }),
        servedCard({ item_id: "m", outcome: "applied" }),
        servedCard({ item_id: "o", outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null })] }),
      ],
    });
    const p = q(render(bar()).container, "[data-canvas-progress]")!;
    expect(p.getAttribute("data-canvas-progress")).toBe("running");
    expect(p.textContent).toBe("1 of 2 updated");
  });
  it("when done: applied to N of M, naming the cards that did not take it and counting the not yet applied", () => {
    put({
      cards: [
        servedCard({ item_id: "n", outcome: "value_refused" }),
        servedCard({ item_id: "m", outcome: "applied" }),
        servedCard({ item_id: "late", outcome: undefined }),
        servedCard({ item_id: "late2", outcome: undefined }),
      ],
    });
    const c = render(bar()).container;
    const p = q(c, "[data-canvas-progress]")!;
    expect(p.getAttribute("data-canvas-progress")).toBe("done");
    expect(p.textContent).toBe("applied to 1 of 4 (not applied: Name of n) (2 not yet applied)");
    expect(q(c, "[data-canvas-not-applied-names]")!.textContent).toContain("Name of n");
    expect(q(c, "[data-canvas-not-yet]")!.textContent).toContain("2 not yet applied");
  });
  it("an expired pending card is settled and named as not applied", () => {
    put({ cards: [servedCard({ item_id: "m", pending: "px", outcome: undefined })] });
    useCanvasStore.setState({ canvasExpired: { px: true } });
    const p = q(render(bar()).container, "[data-canvas-progress]")!;
    expect(p.getAttribute("data-canvas-progress")).toBe("done");
    expect(p.textContent).toBe("applied to 0 of 1 (not applied: Name of m)");
  });
  it("names fall back to the item id; nothing affected shows no progress line", () => {
    put({ cards: [servedCard({ item_id: "ghost", outcome: "failed" })] });
    expect(q(render(bar()).container, "[data-canvas-not-applied-names]")!.textContent).toContain("ghost");
    cleanup();
    put({ cards: [servedCard({ outcome: "applied", cases: [servedCase({ applied_as: "unaffected", landed_on: null })] })] });
    expect(q(render(bar()).container, "[data-canvas-progress]")).toBeNull();
  });
  it("shows a refused or failed change", () => {
    put();
    useCanvasStore.setState({ canvasError: { [cv]: "Not yours." } });
    expect(q(render(bar()).container, "[data-canvas-error]")!.textContent).toBe("Not yours.");
  });
});

describe("reading", () => {
  it("reads once on mount", async () => {
    render(bar());
    await act(async () => { await Promise.resolve(); });
    expect(reads).toBe(1);
  });
  it("a change to the item set re-reads once after 3000ms, and not before", async () => {
    vi.useFakeTimers();
    put();
    const { rerender } = render(bar(["n", "m"]));
    await settleFake(0);
    expect(reads).toBe(1);
    rerender(bar(["n"]));
    await settleFake(2999);
    expect(reads).toBe(1);
    await settleFake(1);
    expect(reads).toBe(2);
    await settleFake(20000);
    expect(reads).toBe(2);
  });
  it("the same set in another order re-reads nothing", async () => {
    vi.useFakeTimers();
    put();
    const { rerender } = render(bar(["n", "m"]));
    await settleFake(0);
    rerender(bar(["m", "n"]));
    await settleFake(10000);
    expect(reads).toBe(1);
  });
});

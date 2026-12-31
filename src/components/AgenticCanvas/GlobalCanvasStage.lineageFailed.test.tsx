/**
 * The lineage canvas (global stage, GRAPH mode) when the lineage read FAILS.
 *
 * invincible-agent #1028: one failed fetch fails the whole read, and the reply says `error: lineage_unavailable`
 * with no edges. Drawn with no lineage lines and no word, that board reads as "these answers are not related",
 * which nobody measured. So the stage must say, in plain words, that lineage could not be read.
 *
 * Everything above the stage is real; the heavy leaves are stubbed, as in GlobalCanvasStage.lazy.test.tsx.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, waitFor, act } from "@testing-library/react";

const h = vi.hoisted(() => ({
  reply: { ok: true, edges: [] } as unknown,
  calls: 0,
}));

vi.mock("@/components/elicitation/AskedSection", () => ({ AskedSection: () => null }));
vi.mock("./AnswerBody", () => ({ AnswerBody: () => <div data-testid="answer-body" /> }));
vi.mock("./CanvasPane", () => ({ CanvasPane: () => null }));
vi.mock("./DockBar", () => ({ DockBar: () => null }));
vi.mock("./PlanningChrome", () => ({ PlanningChrome: () => null }));
vi.mock("./CanvasExportButton", () => ({ CanvasExportButton: () => null }));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<object>()),
  fetchLineageEdges: vi.fn(async () => {
    h.calls += 1;
    return h.reply;
  }),
  fetchCanvases: vi.fn().mockResolvedValue([]),
  saveCanvases: vi.fn().mockResolvedValue(undefined),
}));

import { GlobalCanvasStage } from "./GlobalCanvasStage";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";
import { useAnswerPanelStore } from "@/store/useAnswerPanelStore";

beforeEach(() => {
  h.calls = 0;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 700 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
      }
      observe() {
        this.cb();
      }
      disconnect() {}
      unobserve() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null });
  useStageStore.setState({ focusId: null, fullPane: false, view: "global", groupKey: null });
  useAnswerPanelStore.setState({ sortMode: "TIME" });
});

// No named type: the hand-written Artifact is on the hand-types ratchet, and the store takes these as is.
const answer = (i: number, subject: string): never =>
  ({
    id: `ans-${i}`,
    status: "complete",
    created_at: 1_700_000_000_000 - i * 3_600_000,
    watermark: 0,
    question_text: `question ${i}`,
    summary: `summary ${i}`,
    rendered_output: { archetype: "MULTI_SERIES", components: [{ archetype: "MULTI_SERIES", rows: [] }] },
    routing: { about: { instance_resolved: true, instance_identifier: subject, label: "Dataset" } },
  }) as never;

function mountGraph() {
  useCanvasStore.setState({ artifacts: [answer(1, "urn:li:dataset:a"), answer(2, "urn:li:dataset:b")], currentArtifactId: null });
  useAnswerPanelStore.setState({ sortMode: "GRAPH" });
  render(<GlobalCanvasStage />);
}
const notice = () => document.querySelector("[data-lineage-failed]");
const arrows = () => document.querySelectorAll('[marker-end="url(#lineage-arrow)"]').length;

const lineEdge = (from: string, to: string) => ({ from, to, kind: "lineage", directed: true });
// A new artifacts array re-runs the lineage read, as a new answer arriving does.
const setAnswers = (...subjects: string[]) =>
  act(() => {
    useCanvasStore.setState({ artifacts: subjects.map((s, i) => answer(i + 1, s)), currentArtifactId: null });
  });

describe("the lineage canvas when the lineage read fails", () => {
  it("the producer's failed read is said in plain words, with its code, and no lineage line is drawn", async () => {
    h.reply = { ok: false, error: "lineage_unavailable" };
    mountGraph();
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(h.calls).toBe(1);
    expect(notice()!.textContent).toContain("Lineage could not be read");
    expect(notice()!.textContent).toContain("does not mean these answers are unrelated");
    expect(notice()!.getAttribute("data-lineage-failed")).toBe("lineage_unavailable");
    expect(notice()!.getAttribute("role")).toBe("status");
    expect(arrows()).toBe(0);
  });

  it("a read that found nothing shows NO failure notice: the control, so the arm above is not always-on", async () => {
    h.reply = { ok: true, edges: [] };
    mountGraph();
    await waitFor(() => expect(h.calls).toBe(1));
    // Let the resolved promise's state update land before looking.
    await new Promise((r) => setTimeout(r, 0));
    expect(notice()).toBeNull();
  });

  it("a read that found an edge draws its line and shows no notice: proves the line counter can see a line", async () => {
    h.reply = { ok: true, edges: [{ from: "ans-1", to: "ans-2", kind: "lineage", directed: true }] };
    mountGraph();
    await waitFor(() => expect(arrows()).toBe(1));
    expect(notice()).toBeNull();
  });

  it("outside GRAPH mode there is no lineage read and no notice", async () => {
    h.reply = { ok: false, error: "lineage_unavailable" };
    useCanvasStore.setState({ artifacts: [answer(1, "urn:li:dataset:a"), answer(2, "urn:li:dataset:b")], currentArtifactId: null });
    useAnswerPanelStore.setState({ sortMode: "TIME" });
    render(<GlobalCanvasStage />);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.calls).toBe(0);
    expect(notice()).toBeNull();
  });
});

describe("the lineage canvas from one read to the next", () => {
  it("fail, good read, fail, then down to one answer: the notice and the lines follow the LATEST read", async () => {
    h.reply = { ok: false, error: "lineage_unavailable" };
    mountGraph();
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(arrows()).toBe(0);

    // A good read clears the notice and draws its line.
    h.reply = { ok: true, edges: [lineEdge("ans-1", "ans-2")] };
    setAnswers("urn:li:dataset:a", "urn:li:dataset:b");
    await waitFor(() => expect(arrows()).toBe(1));
    expect(notice()).toBeNull();

    // A later failure brings the notice back AND takes the old line away, or the board would draw a
    // line under a sentence saying no lineage lines are drawn.
    h.reply = { ok: false, error: "lineage_unavailable" };
    setAnswers("urn:li:dataset:a", "urn:li:dataset:b");
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(arrows()).toBe(0);
    expect(h.calls).toBe(3);

    // Below two subjects there is no read to fail, so the notice goes.
    setAnswers("urn:li:dataset:a");
    await waitFor(() => expect(notice()).toBeNull());
    expect(h.calls).toBe(3);
  });
});

describe("the notice and the focus bar", () => {
  it("the notice goes away while a card is focused and comes back on the overview", async () => {
    h.reply = { ok: false, error: "lineage_unavailable" };
    mountGraph();
    await waitFor(() => expect(notice()).not.toBeNull());
    act(() => useStageStore.getState().focus("ans-1"));
    expect(useStageStore.getState().focusId).toBe("ans-1");
    expect(notice()).toBeNull();
    act(() => useStageStore.setState({ focusId: null }));
    expect(notice()).not.toBeNull();
  });

  it("the notice goes away while the stage is full-pane", async () => {
    h.reply = { ok: false, error: "lineage_unavailable" };
    mountGraph();
    await waitFor(() => expect(notice()).not.toBeNull());
    act(() => useStageStore.setState({ fullPane: true }));
    expect(notice()).toBeNull();
  });
});

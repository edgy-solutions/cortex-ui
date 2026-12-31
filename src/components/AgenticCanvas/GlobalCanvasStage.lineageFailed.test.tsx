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
import { render, cleanup, waitFor } from "@testing-library/react";
import type { Artifact } from "@/api/types";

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

const answer = (i: number, subject: string): Artifact =>
  ({
    id: `ans-${i}`,
    status: "complete",
    created_at: 1_700_000_000_000 - i * 3_600_000,
    watermark: 0,
    question_text: `question ${i}`,
    summary: `summary ${i}`,
    rendered_output: { archetype: "MULTI_SERIES", components: [{ archetype: "MULTI_SERIES", rows: [] }] },
    routing: { about: { instance_resolved: true, instance_identifier: subject, label: "Dataset" } },
  }) as unknown as Artifact;

function mountGraph() {
  useCanvasStore.setState({ artifacts: [answer(1, "urn:li:dataset:a"), answer(2, "urn:li:dataset:b")], currentArtifactId: null });
  useAnswerPanelStore.setState({ sortMode: "GRAPH" });
  render(<GlobalCanvasStage />);
}
const notice = () => document.querySelector("[data-lineage-failed]");
const arrows = () => document.querySelectorAll('[marker-end="url(#lineage-arrow)"]').length;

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

/**
 * THE REVIEW PANE GETS THE CANVAS CARD'S FIX (architect via Chris, 2026-12-07: "Review pane: the same
 * fix as the canvas card").
 *
 * A pending task's acting row pins to the bottom of whatever scrolls it (`sticky bottom-0`,
 * `actRowPinned.test.tsx`). Chromium pins sticky to the scroller's CONTENT box, so the review pane's
 * `p-6` left the row resting 24px above the visible bottom with warning text showing beneath it
 * (measured in Chromium against the old code, 12-07; 0.0px with this fix). The scroller therefore drops
 * its bottom padding while a pending task's review is shown, and keeps it otherwise.
 *
 * jsdom does no layout: this seals the CLASSES the browser probe measured.
 * Invented referents (config names the case).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { CanvasPane } from "./CanvasPane";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";
import { taskToArtifact } from "@/lib/taskArtifact";
import type { HumanTask } from "@/store/useHumanTaskStore";

const DECL = {
  kind: "widget_review",
  declared: true,
  archetype: "APPROVAL_TASK",
  badge: "",
  title: "Widget review",
  accepts: ["keep_widget", "swap_widget"],
  reason_required: [] as string[],
};
const LONG = "Do not lift the widget housing without the second hand on the brace. ".repeat(12);
const OPTIONS = {
  options: [
    { verb: "keep_widget", label: "Keep it", warnings: [{ dmc: "DM-WIDGET-01", warning: "W1", text: LONG }] },
    { verb: "swap_widget", label: "Swap it", warnings: [{ dmc: "DM-WIDGET-02", warning: "W2", text: LONG }] },
  ],
};
const row = (o: Partial<HumanTask> = {}): HumanTask => ({
  id: "row-p1",
  taskId: "utask-p1",
  workflowId: "wf-p1",
  audience: "widget_review:bench-3",
  kind: "widget_review",
  status: "pending",
  title: "Widget W-7 on bench 3: choose",
  summary: "Two options.",
  requestedBy: "",
  subjectRef: "widget:W-7",
  createdAt: 1_700_000_000_000,
  declaration: DECL,
  payload: OPTIONS,
  ...o,
});

const mount = (o: Partial<HumanTask>, tab: "answer" | "map" = "answer") => {
  const a = taskToArtifact(row(o));
  useCanvasStore.setState({ artifacts: [a], currentArtifactId: a.id });
  useStageStore.setState({ focusTab: tab });
  const { container } = render(<CanvasPane />);
  const sc = container.querySelector("[data-review-scroller]");
  expect(sc, "the review scroller is marked").not.toBeNull();
  return { container, cls: (sc as HTMLElement).className.split(/\s+/) };
};
const bottomPadded = (cls: string[]) => cls.some((c) => /^(p|py|pb)-/.test(c));

beforeEach(() => useStageStore.setState({ focusTab: "answer" }));
afterEach(() => {
  cleanup();
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null });
});

describe("review pane scroller under a pending task", () => {
  it("a PENDING task's review: no bottom padding, sides and top kept (px-6 pt-6), and its row is pinned", () => {
    const { container, cls } = mount({});
    expect(bottomPadded(cls), cls.join(" ")).toBe(false);
    expect(cls).toEqual(expect.arrayContaining(["px-6", "pt-6"]));
    // the row this padding is removed FOR is actually in this scroller
    expect(container.querySelector("[data-review-scroller] [data-task-act-pinned]")).not.toBeNull();
  });

  it("a DECIDED task's review keeps its padding (p-6): no row to pin", () => {
    const { container, cls } = mount({ status: "approved", decision: "swap_widget" });
    expect(cls).toContain("p-6");
    expect(container.querySelector("[data-task-act-pinned]")).toBeNull();
  });

  it("the Workflow view of a pending task keeps its padding (p-6): nothing acts there", () => {
    const { cls } = mount({}, "map");
    expect(cls).toContain("p-6");
  });
});

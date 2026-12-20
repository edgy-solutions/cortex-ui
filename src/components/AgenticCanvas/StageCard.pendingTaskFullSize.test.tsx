/**
 * A PENDING TASK CARD IS DRAWN FULL SIZE; A DECIDED ONE SHRINKS AGAIN (Chris, 2026-12-07).
 *
 * The option row of a task with warnings is pinned with `position: sticky` (ApprovalTaskCard). Under
 * FitBox's `transform: scale`, Chromium misplaced it: at scale 0.45 the row rested at 45% of the visible
 * height and, under long warnings, scrolled out of view. Unscaled, it held at 100% at every scroll
 * position. So a pending task renders on the unscaled branch, as a resized card does; a decided task
 * has no row and goes back to the FitBox preview.
 *
 * And the footer: the question text truncates in its OWN span. `truncate` on the flex row could not
 * draw an ellipsis and, with `justify-end`, cut the START of a long question (asset 1010, 12-06).
 * jsdom does no layout, so both are sealed by structure; the browser probe measured them.
 *
 * Invented referents (config names the case).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { HumanTask as WireHumanTask } from "@/api/generated/bff";
import type { HumanTask } from "@/store/useHumanTaskStore";
import { taskToArtifact } from "@/lib/taskArtifact";

vi.mock("@/components/elicitation/AskedSection", () => ({ AskedSection: () => null }));
vi.mock("./AnswerBody", () => ({ AnswerBody: () => <div data-testid="answer-body" /> }));

import { StageCard } from "./StageCard";

vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
afterEach(cleanup);

const task = (status: WireHumanTask["status"]): HumanTask => ({
  id: `row-${status}`,
  taskId: `t-${status}`,
  workflowId: "wf-w1",
  audience: "widget_review:bench-3",
  kind: "widget_review",
  status: status as HumanTask["status"],
  title: "Widget W-7 on bench 3: choose",
  summary: "Two options",
  requestedBy: "",
  subjectRef: null,
  payload: null,
  createdAt: Date.now() - 3_600_000,
});

const mount = (status: WireHumanTask["status"]) => {
  render(
    <StageCard artifact={taskToArtifact(task(status))} focused={false} open onClick={() => {}} onDoubleClick={() => {}} style={{}} />,
  );
  // The subject: the body mounted. A card that drew no body would pass every "no FitBox" arm.
  expect(document.querySelector('[data-testid="answer-body"]'), "no body mounted").not.toBeNull();
};

describe("pending task cards are full size; decided ones shrink", () => {
  it("a PENDING task renders unscaled: no FitBox around its body", () => {
    mount("pending");
    expect(document.querySelector("[data-fitbox]")).toBeNull();
    const body = document.querySelector('[data-testid="answer-body"]')!;
    expect(body.closest(".overflow-auto"), "the unscaled branch scrolls its own body").not.toBeNull();
  });

  it("a PENDING task's scroller has no bottom padding (the pinned row sits flush, nothing shows beneath it)", () => {
    // Chromium pins `sticky bottom-0` to the scroller's CONTENT box: with `p-3` the row floated 12.5px up
    // and warning text showed under it (probe, 2026-12-07).
    mount("pending");
    const panel = document.querySelector<HTMLElement>("[data-stage-panel]");
    expect(panel, "no panel scroller").not.toBeNull();
    const cls = panel!.className.split(/\s+/);
    expect(cls).toContain("overflow-auto");
    expect(cls.filter((c) => /^(p|py|pb)-/.test(c))).toEqual([]);
  });

  // Any status but `pending` is decided: the two the producer writes without a person, and verbs on and off the
  // old hand-held list (Lane 1, 2026-12-20: a decided status is the declared verb itself).
  for (const s of ["approved", "rejected", "acknowledged", "superseded", "timed_out", "replace_after_resupply"]) {
    it(`a decided (${s}) task goes back to the FitBox preview`, () => {
      mount(s);
      const fit = document.querySelector("[data-fitbox]");
      expect(fit).not.toBeNull();
      expect(fit!.querySelector('[data-testid="answer-body"]')).not.toBeNull();
    });
  }

  it("an answer (no task) still renders on the FitBox preview", () => {
    const a = { ...taskToArtifact(task("pending")), id: "ans-1", task_ref: undefined };
    render(<StageCard artifact={a} focused={false} open onClick={() => {}} onDoubleClick={() => {}} style={{}} />);
    expect(document.querySelector("[data-fitbox]")).not.toBeNull();
  });
});

describe("the footer question truncates at its end, in its own span", () => {
  const Q = "START which widgets on bench 3 carry an open finding and what does each choice cost END";
  for (const face of ["front", "back"]) {
    it(`${face} face: the text span truncates; the flex row does not`, () => {
      const a = { ...taskToArtifact(task("pending")), id: "ans-q", task_ref: undefined, question_text: Q };
      render(<StageCard artifact={a} focused={false} onClick={() => {}} onDoubleClick={() => {}} style={{}} />);
      const t = document.querySelector<HTMLElement>(`[data-face="${face}"] [data-stage-question]`);
      expect(t, `${face} face drew no question`).not.toBeNull();
      expect(t!.textContent).toBe(Q);
      expect(t!.className).toMatch(/\btruncate\b/);
      expect(t!.className).toMatch(/\bmin-w-0\b/);
      const row = t!.parentElement!;
      expect(row.className).toMatch(/\bflex\b/);
      expect(row.className).not.toMatch(/\btruncate\b/);
      expect(row.className).toMatch(/\bmin-w-0\b/);
    });
  }
});

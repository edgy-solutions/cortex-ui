/**
 * THE OPTION ROW STAYS IN REACH WHEN WARNINGS ARE SHOWN (architect via Chris, 2026-12-06, asset 1010).
 *
 * Seen on the canvas: a task whose options carry long served warnings pushed its buttons below the
 * card's visible area, so choosing meant scrolling past every warning first. The warnings stay ABOVE,
 * whole (the `1566669` rule); the acting block is pinned to the bottom of whatever scrolls the card.
 *
 * jsdom does no layout, so this seals the STRUCTURE the browser probe measured (Chromium, 12-07):
 * the pinned block is a direct child of the card (sticky travels only within its parent), it is
 * opaque, and it carries the buttons. Without warnings nothing is pinned; a decided task has no row.
 *
 * Invented referents (config names the case): kind, verbs and texts are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { ApprovalTaskCard, type ApprovalTaskPayload } from "./ApprovalTaskCard";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";
import { taskToArtifact } from "@/lib/taskArtifact";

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
const WITH_WARNINGS = {
  options: [
    { verb: "keep_widget", label: "Keep it", warnings: [{ dmc: "DM-WIDGET-01", warning: "W1", text: LONG }] },
    { verb: "swap_widget", label: "Swap it", warnings: [{ dmc: "DM-WIDGET-02", warning: "W2", text: LONG }] },
  ],
};
const WITHOUT_WARNINGS = { options: [{ verb: "keep_widget", label: "Keep it" }, { verb: "swap_widget", label: "Swap it" }] };

const row = (o: Partial<HumanTask> = {}): HumanTask => ({
  id: "row-w1",
  taskId: "utask-w1",
  workflowId: "wf-w1",
  audience: "widget_review:bench-3",
  kind: "widget_review",
  status: "pending",
  title: "Widget W-7 on bench 3: choose",
  summary: "Two options.",
  requestedBy: "",
  subjectRef: "widget:W-7",
  createdAt: 1_700_000_000_000,
  declaration: DECL,
  ...o,
});

const cardTask = (o: Partial<HumanTask>): ApprovalTaskPayload => {
  const comp = taskToArtifact(row(o)).rendered_output!.components[0] as { archetype: string; task: ApprovalTaskPayload };
  expect(comp.archetype).toBe("APPROVAL_TASK");
  return comp.task;
};

const pinned = () => document.querySelector<HTMLElement>("[data-task-act-pinned]");
const verbs = () => [...document.querySelectorAll("[data-verb]")].map((b) => b.getAttribute("data-verb"));

beforeEach(() => useHumanTaskStore.getState().reset());
afterEach(cleanup);

describe("the option row is pinned when warnings are shown", () => {
  it("pending, with warnings: the buttons sit in a sticky, opaque block that is a direct child of the card", () => {
    render(<ApprovalTaskCard task={cardTask({ payload: WITH_WARNINGS })} />);
    // The subject: the warnings really drew, else "pinned" would be pinned over nothing.
    expect(document.body.textContent).toContain("Do not lift the widget housing");
    const p = pinned();
    expect(p, "no pinned acting block").not.toBeNull();
    const cls = p!.className.split(/\s+/);
    for (const c of ["sticky", "bottom-0", "bg-slate-900", "z-10"]) expect(cls, `missing ${c}`).toContain(c);
    // Sticky travels only within its parent: the parent must be the tall card itself.
    expect(p!.parentElement!.classList.contains("glass-panel")).toBe(true);
    // The buttons are inside it, all of them.
    expect([...p!.querySelectorAll("[data-verb]")].map((b) => b.getAttribute("data-verb"))).toEqual(DECL.accepts);
    expect(verbs()).toEqual(DECL.accepts);
  });

  it("the warnings are ABOVE the pinned block, not inside it (every text whole, nothing hidden behind it)", () => {
    render(<ApprovalTaskCard task={cardTask({ payload: WITH_WARNINGS })} />);
    const p = pinned()!;
    expect(p.textContent).not.toContain("Do not lift");
    const warningNode = [...document.querySelectorAll("*")].find(
      (e) => e.children.length === 0 && e.textContent?.includes("Do not lift"),
    )!;
    expect(warningNode.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("pending, no warnings: nothing is pinned, the buttons are still drawn", () => {
    render(<ApprovalTaskCard task={cardTask({ payload: WITHOUT_WARNINGS })} />);
    expect(verbs()).toEqual(DECL.accepts);
    expect(pinned()).toBeNull();
    expect(document.querySelector(".sticky")).toBeNull();
  });

  it("decided, with warnings: no row at all, the card says Decided", () => {
    render(<ApprovalTaskCard task={cardTask({ payload: WITH_WARNINGS, status: "approved", decision: "keep_widget" })} />);
    expect(verbs()).toEqual([]);
    expect(pinned()).toBeNull();
    expect(document.querySelector("[data-task-settled]")?.textContent).toMatch(/^Decided: /);
  });
});

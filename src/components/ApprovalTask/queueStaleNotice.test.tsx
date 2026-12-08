/**
 * A CARD THAT MAY BE STALE SAYS SO, BESIDE ITS BUTTONS (architect via Chris, 2026-12-07: "the bounded queue read
 * with a visible failure").
 *
 * When the task list cannot be read (a refusal, or a read past `QUEUE_READ_TIMEOUT_MS`), a task decided elsewhere
 * cannot leave the canvas; the card still here says it may already be decided, in the acting block, so the person
 * reads it where they press. The badge's "unavailable" was the only sign before, out of view of the card.
 *
 * Population: the notice lives in `TaskActNotices`, so the last arm walks every component that acts on a task
 * (`useTaskAct(`) and requires it to mount `TaskActNotices`; a new acting card that does not is red here.
 *
 * Invented referents (config names the case): kind, verbs and texts are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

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
const WITH_WARNINGS = {
  options: [
    { verb: "keep_widget", label: "Keep it", warnings: [{ dmc: "DM-WIDGET-01", warning: "W1", text: "Brace first." }] },
    { verb: "swap_widget", label: "Swap it" },
  ],
};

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
const cardTask = (o: Partial<HumanTask> = {}): ApprovalTaskPayload => {
  const comp = taskToArtifact(row(o)).rendered_output!.components[0] as { archetype: string; task: ApprovalTaskPayload };
  expect(comp.archetype).toBe("APPROVAL_TASK");
  return comp.task;
};

const STALL = "the task list did not answer within 15 s";
const notice = () => document.querySelector<HTMLElement>("[data-queue-stale]");
const verbs = () => [...document.querySelectorAll("[data-verb]")];

beforeEach(() => useHumanTaskStore.getState().reset());
afterEach(cleanup);

describe("the acting card when the task list could not be read", () => {
  it("pending: says it may already be decided, with the reason, in the block that holds the buttons", () => {
    useHumanTaskStore.setState({ queueError: STALL });
    render(<ApprovalTaskCard task={cardTask()} />);
    const n = notice();
    expect(n, "no stale notice").not.toBeNull();
    expect(n!.textContent).toContain("may already be decided");
    expect(n!.textContent).toContain(STALL);
    // Beside the buttons: the same acting block holds both, and the buttons are still there to press.
    expect(verbs().length).toBe(2);
    expect(verbs().every((v) => n!.parentElement!.contains(v))).toBe(true);
  });

  it("pending with warnings: the notice rides in the PINNED block, so it is in view where the buttons are", () => {
    useHumanTaskStore.setState({ queueError: STALL });
    render(<ApprovalTaskCard task={cardTask({ payload: WITH_WARNINGS })} />);
    const pinned = document.querySelector("[data-task-act-pinned]");
    expect(pinned, "no pinned block").not.toBeNull();
    expect(pinned!.contains(notice())).toBe(true);
  });

  it("the list read fine: no notice", () => {
    render(<ApprovalTaskCard task={cardTask()} />);
    expect(verbs().length).toBe(2);
    expect(notice()).toBeNull();
  });

  it("the next good read clears it, on the card already drawn", async () => {
    useHumanTaskStore.setState({ queueError: STALL });
    const { rerender } = render(<ApprovalTaskCard task={cardTask()} />);
    expect(notice()).not.toBeNull();
    useHumanTaskStore.setState({ queueError: null });
    rerender(<ApprovalTaskCard task={cardTask()} />);
    expect(notice()).toBeNull();
  });
});

describe("population: every component that acts on a task mounts the notices", () => {
  const SRC = path.resolve(__dirname, "../..");
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
    });
  const actors = walk(SRC).filter((f) => /\buseTaskAct\(/.test(fs.readFileSync(f, "utf8")));

  it("the census finds the acting cards (a floor, so an empty walk is not a pass)", () => {
    expect(actors.length).toBeGreaterThanOrEqual(5);
  });

  it("each of them draws <TaskActNotices", () => {
    const missing = actors.filter((f) => !/<TaskActNotices\b/.test(fs.readFileSync(f, "utf8")));
    expect(missing.map((f) => path.relative(SRC, f))).toEqual([]);
  });
});

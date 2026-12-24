/**
 * A TASK CARD'S META LINE SAYS THE TASK'S STATE, NEVER THE ANSWER ROW'S.
 *
 * Chris's liaison screenshot, 10-28: two canvas task cards read "PENDING" in the header and
 * "complete · 24h ago" under the title. A task-artifact's `status` is `complete` by construction
 * (taskToArtifact makes it so the card displays); the lifecycle rides `task_ref.task_state`.
 *
 * The artifact is built by the REAL `taskToArtifact`, the function the live sync runs, so the
 * fixture cannot carry a status the producer would not.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { HumanTask as WireHumanTask } from "@/api/generated/bff";
import type { HumanTask } from "@/store/useHumanTaskStore";
import { taskToArtifact } from "@/lib/taskArtifact";
import { taskStateWord } from "@/lib/taskDeclaration";

vi.mock("@/components/elicitation/AskedSection", () => ({ AskedSection: () => null }));
vi.mock("./AnswerBody", () => ({ AnswerBody: () => <div data-testid="answer-body" /> }));

import { StageCard } from "./StageCard";

vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
afterEach(cleanup);

/** Task states as the producer writes them (Lane 1, 2026-12-20): `pending`; `superseded` and `timed_out`, which no
 *  person decides; and the decision verb itself. The verbs are the declaration's, so there is no closed list to be
 *  exhaustive over: this is a sample across the species, plus a verb that was never on cortex's old union and the
 *  two fixed values that union lacked. Each must read as itself. */
const STATES: readonly WireHumanTask["status"][] = [
  "pending", "superseded", "timed_out",
  "approved", "rejected", "acknowledged", "redriven",
  "accepted", "concurred", "not_concurred", "returned_for_rework",
  "linked", "new_hazard", "dismissed", "redrafted", "withdrawn",
  "replace_after_resupply",
];

const humanTask = (status: WireHumanTask["status"]): HumanTask => ({
  id: `row-${status}`,
  taskId: `t-${status}`,
  workflowId: "wf-1",
  audience: "maint_fault_approval:SUSTAINMENT",
  kind: "workflow_ack",
  status: status as HumanTask["status"],
  title: "Fault MRAD-ARR-0417 on dis:2:1:1010: choose a disposition",
  summary: "Four options, each citing the manual and the spares",
  requestedBy: "",
  subjectRef: null,
  payload: null,
  createdAt: Date.now() - 24 * 3_600_000,
});

const metaOf = (status: WireHumanTask["status"], decision?: string): string => {
  const a = taskToArtifact({ ...humanTask(status), decision });
  render(<StageCard artifact={a} focused={false} onClick={() => {}} onDoubleClick={() => {}} style={{}} />);
  const meta = document.querySelector('[data-testid="stage-tile-meta"]');
  // The meta line is the subject; a card that drew none would pass every "not complete" arm.
  expect(meta, "the task card drew no meta line").not.toBeNull();
  return meta!.textContent!;
};

describe("a canvas task card shows the task's state, not the answer's", () => {
  it("the producer really does stamp a task-artifact `complete` (the premise of this seal)", () => {
    expect(taskToArtifact(humanTask("pending")).status).toBe("complete");
  });

  it("a PENDING task reads pending, with its age", () => {
    const meta = metaOf("pending");
    expect(meta).toContain("pending · ");
    expect(meta).toContain("24h ago");
    expect(meta).not.toContain("complete");
  });

  it("a decided task names the decision made, not the stored state", () => {
    const meta = metaOf("approved", "replace_now");
    expect(meta.startsWith(`${taskStateWord("approved", "replace_now")} · `)).toBe(true);
    expect(meta).not.toContain("approved");
  });

  it("every task state reads as itself, and none reads complete", () => {
    const wrong: string[] = [];
    for (const s of STATES) {
      const meta = metaOf(s);
      if (!meta.startsWith(`${s} · `) || meta.includes("complete")) wrong.push(`${s} → "${meta}"`);
      cleanup();
    }
    expect(wrong).toEqual([]);
  });

  it("an answer still reads its own status (the task branch did not swallow it)", () => {
    const a = { ...taskToArtifact(humanTask("pending")), id: "ans-1", task_ref: undefined };
    render(<StageCard artifact={a} focused={false} onClick={() => {}} onDoubleClick={() => {}} style={{}} />);
    expect(document.querySelector('[data-testid="stage-tile-meta"]')!.textContent).toContain("complete · ");
  });
});

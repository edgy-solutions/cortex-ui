/**
 * A DECIDED TASK OPENED AGAIN FROM THE LIST OFFERS NO DECISION, AND SAYS WHICH ONE WAS MADE.
 *
 * 2026-12-01, on sandbox (Chris): a maintenance disposition was decided ("Replace after resupply"), its card went
 * green, and clicking the same task in the answers list drew the card again WITH ALL ITS OPTIONS, under a badge and
 * a HUD that both said "approved". The card hid its verbs on its own mount's press only, and the store marked every
 * accepted act `approved` whatever the verb was.
 *
 * Driven the way the screen drives it: a pending row in the task store, the card built from it by `taskToArtifact`,
 * a press that the (mocked) server accepts, then the card built AGAIN from the store and mounted fresh. The store,
 * the adapter and `markTaskResolvedByTaskId` are the real ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

const { act: actOnHumanTask } = vi.hoisted(() => ({ act: vi.fn() }));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<typeof import("@/api/client")>()),
  actOnHumanTask: (...a: unknown[]) => actOnHumanTask(...a),
  fetchNoticeProvenance: () => new Promise(() => {}),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { ApprovalTaskCard, type ApprovalTaskPayload } from "./ApprovalTaskCard";
import { TriageTaskCard, type TriageTaskPayload } from "@/components/TriageTask/TriageTaskCard";
import { GroupedReviewTable } from "@/components/GroupedReview/GroupedReviewTable";
import type { ReviewBatch } from "@/components/GroupedReview/types";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { WorkflowLens } from "@/components/AgenticCanvas/WorkflowLens";
import { TaskContextCard } from "@/components/HUD/TaskContextCard";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";
import { useCanvasStore } from "@/store/useCanvasStore";
import { taskToArtifact } from "@/lib/taskArtifact";
import { markTaskResolvedByTaskId } from "@/lib/useTaskArtifactSync";
import { taskStateWord } from "@/lib/taskDeclaration";

/** A disposition kind as the server declares one: verbs that are not `approved`, none needing a reason. */
const DISPOSITION = {
  kind: "maint_fault_approval",
  declared: true,
  archetype: "APPROVAL_TASK",
  badge: "",
  title: "Maintenance disposition",
  accepts: ["replace_now", "replace_after_resupply", "defer_with_restriction", "evacuate_for_depot"],
  reason_required: [] as string[],
};

const row = (o: Partial<HumanTask> = {}): HumanTask => ({
  id: "row-1010",
  taskId: "utask-1010",
  workflowId: "wf-1010",
  audience: "maint_fault_approval:edge-02",
  kind: "maint_fault_approval",
  status: "pending",
  title: "Fault MRAD-ARR-0417 on dis:2:1:1010: choose a disposition",
  summary: "Four options.",
  requestedBy: "11111111-1111-4111-8111-111111111111",
  subjectRef: "dis:2:1:1010",
  createdAt: 1_700_000_000_000,
  declaration: DISPOSITION,
  ...o,
});

/** The card the screen would mount for the store's current copy of the row, as the list opens it. */
function cardFromStore(taskId: string): ApprovalTaskPayload {
  const t = useHumanTaskStore.getState().tasks.find((x) => x.taskId === taskId)!;
  const comp = taskToArtifact(t).rendered_output!.components[0] as { archetype: string; task: ApprovalTaskPayload };
  expect(comp.archetype).toBe("APPROVAL_TASK");
  return comp.task;
}

const verbButtons = () => [...document.querySelectorAll("[data-verb]")].map((b) => b.getAttribute("data-verb"));

beforeEach(() => {
  useHumanTaskStore.getState().reset();
  actOnHumanTask.mockReset();
});
afterEach(cleanup);

describe("a decided task opened again from the list", () => {
  it("offers no decision, and every place that names its state names the decision made", async () => {
    useHumanTaskStore.getState().upsertTask(row());
    render(<ApprovalTaskCard task={cardFromStore("utask-1010")} />);
    expect(verbButtons()).toEqual(DISPOSITION.accepts);

    actOnHumanTask.mockResolvedValue({ workflow_resumed: true });
    fireEvent.click(document.querySelector('[data-verb="replace_after_resupply"]')!);
    await waitFor(() => expect(useHumanTaskStore.getState().tasks[0].status).not.toBe("pending"));
    expect(useHumanTaskStore.getState().tasks[0].decision).toBe("replace_after_resupply");

    // Opened again: a NEW mount, built from the store, exactly as clicking the row in the list does.
    cleanup();
    const again = cardFromStore("utask-1010");
    const { container } = render(<ApprovalTaskCard task={again} />);
    expect(verbButtons()).toEqual([]);
    expect(container.querySelector("[data-reason-input]")).toBeNull();
    expect(container.querySelector("[data-task-settled]")?.textContent).toBe("Decided: Replace after resupply");
    expect(container.textContent).not.toMatch(/approved/i);
    expect(actOnHumanTask).toHaveBeenCalledTimes(1);

    // The HUD reads the same task_ref.
    cleanup();
    const art = taskToArtifact(useHumanTaskStore.getState().tasks[0]);
    expect(art.task_ref?.decision).toBe("replace_after_resupply");
    useCanvasStore.getState().reconcileTaskArtifacts([art]);
    useCanvasStore.setState({ currentArtifactId: art.id });
    const hud = render(<TaskContextCard />);
    expect(hud.container.textContent).toContain("Replace after resupply");
    expect(hud.container.textContent).not.toMatch(/approved/i);
  });

  it("a 409 settles the row with the SERVER's decision, not the verb pressed", async () => {
    useHumanTaskStore.getState().upsertTask(row());
    render(<ApprovalTaskCard task={cardFromStore("utask-1010")} />);
    actOnHumanTask.mockRejectedValue({
      response: { status: 409, data: { detail: { error: "task_already_resolved", decision: "replace_now", acted_by: "bob" } } },
    });
    fireEvent.click(document.querySelector('[data-verb="evacuate_for_depot"]')!);
    await waitFor(() => expect(useHumanTaskStore.getState().tasks[0].decision).toBe("replace_now"));
    cleanup();
    render(<ApprovalTaskCard task={cardFromStore("utask-1010")} />);
    expect(verbButtons()).toEqual([]);
    expect(document.querySelector("[data-task-settled]")?.textContent).toBe("Decided: Replace now");
  });

  it("a settled state with no decision held still offers nothing, and draws the state as served", () => {
    render(<ApprovalTaskCard task={{ ...cardFromStoreless(), task_state: "rejected" }} />);
    expect(verbButtons()).toEqual([]);
    expect(document.querySelector("[data-task-settled]")?.textContent).toBe("Decided: rejected");
  });

  it("an open task, stated or not, still offers its verbs", () => {
    for (const task_state of ["pending", undefined] as const) {
      render(<ApprovalTaskCard task={{ ...cardFromStoreless(), task_state }} />);
      expect(verbButtons()).toEqual(DISPOSITION.accepts);
      expect(document.querySelector("[data-task-settled]")).toBeNull();
      cleanup();
    }
  });
});

function cardFromStoreless(): ApprovalTaskPayload {
  const comp = taskToArtifact(row()).rendered_output!.components[0] as { task: ApprovalTaskPayload };
  return comp.task;
}

describe("the other task cards that draw their own options", () => {
  const triage = (task_state: TriageTaskPayload["task_state"], decision?: string): TriageTaskPayload => ({
    task_id: "utask-t",
    kind: "extraction_triage",
    task_state,
    ...(decision ? { decision } : {}),
    title: "Extraction failed",
    summary: "",
    audience: "triage",
    requested_by: "system",
    subject_ref: null,
    warnings: [],
    reason_code: "no_text",
  });
  const triageButtons = () => [...document.querySelectorAll("button")].map((b) => b.textContent?.trim()).filter((t) => /Acknowledge|Re-drive/.test(t ?? ""));

  it("triage: settled offers neither button and names the decision; open offers both", () => {
    render(<TriageTaskCard task={triage("redriven", "redriven")} />);
    expect(triageButtons()).toEqual([]);
    expect(document.querySelector("[data-task-settled]")?.textContent).toBe("Decided: Redriven");
    cleanup();
    render(<TriageTaskCard task={triage("pending")} />);
    expect(triageButtons()).toEqual(["Acknowledge", "Re-drive"]);
  });

  it("triage settles as its own verb in the store, not as approved", async () => {
    useHumanTaskStore.getState().upsertTask(row({ taskId: "utask-t", id: "row-t", kind: "extraction_triage" }));
    actOnHumanTask.mockResolvedValue({ workflow_resumed: true });
    render(<TriageTaskCard task={triage("pending")} />);
    fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Re-drive")!);
    await waitFor(() => expect(useHumanTaskStore.getState().tasks[0].status).not.toBe("pending"));
    expect(useHumanTaskStore.getState().tasks[0]).toMatchObject({ status: "redriven", decision: "redriven" });
  });

  it("grouped review: a batch this page already resolved opens resolved; an open one does not", () => {
    const batch: ReviewBatch = {
      batch_id: "utask-g",
      notice_id: "PCN-1",
      notice_type: "PCN",
      notice_fingerprint: "fp",
      approver: "me",
      items: [{ mpn: "M1", proposed_disposition: "archive", needs_review: false }],
    };
    const resolveButton = () => [...document.querySelectorAll("button")].find((b) => /^Resolv/.test(b.textContent?.trim() ?? ""))!;
    useHumanTaskStore.getState().upsertTask(row({ taskId: "utask-g", id: "row-g", kind: "grouped_review" }));
    render(<GroupedReviewTable batch={batch} />);
    expect(resolveButton().textContent).toMatch(/Resolve 1/);
    expect((resolveButton() as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    markTaskResolvedByTaskId("utask-g", "approved");
    render(<GroupedReviewTable batch={batch} />);
    expect(resolveButton().textContent).toMatch(/Resolved/);
    expect((resolveButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("a batch rejected on the canvas settles as rejected in the store, through the interpreter", async () => {
    const w = window as { __RUNTIME_CONFIG__?: unknown };
    w.__RUNTIME_CONFIG__ = { VITE_REVIEW_ROW_EDITS: "true" };
    try {
      useHumanTaskStore.getState().upsertTask(row({ taskId: "utask-r", id: "row-r", kind: "grouped_review" }));
      actOnHumanTask.mockResolvedValue({ accepted: true });
      const batch: ReviewBatch = {
        batch_id: "utask-r",
        notice_id: "PCN-1",
        notice_type: "PCN",
        notice_fingerprint: "fp",
        approver: "me",
        items: [{ mpn: "M1", proposed_disposition: "archive", needs_review: false }],
      };
      render(<SemanticInterpreter payload={{ components: [{ archetype: "GROUPED_REVIEW", batch }] } as never} />);
      for (const sel of ["[data-review-reject]", '[data-review-reject-reason="parts_unusable"]', "[data-review-reject-confirm]"]) {
        fireEvent.click(document.querySelector(sel)!);
      }
      await waitFor(() => expect(useHumanTaskStore.getState().tasks[0].status).not.toBe("pending"));
      expect(useHumanTaskStore.getState().tasks[0]).toMatchObject({ status: "rejected", decision: "rejected" });
    } finally {
      w.__RUNTIME_CONFIG__ = undefined;
    }
  });

  it("the workflow lens names the decision made, not the stored state", () => {
    render(<WorkflowLens taskRef={{ ...taskToArtifact(row({ status: "approved", decision: "replace_now" })).task_ref! }} />);
    expect(document.body.textContent).toContain(taskStateWord("approved", "replace_now"));
    expect(taskStateWord("approved", "replace_now")).not.toBe(taskStateWord("approved", undefined));
  });
});

describe("taskStateWord", () => {
  it("open reads pending; a held decision reads as itself; otherwise the stored state", () => {
    expect(taskStateWord(undefined, "x_y")).toBe("pending");
    expect(taskStateWord("pending", "x_y")).toBe("pending");
    expect(taskStateWord("approved", "replace_after_resupply")).toBe("Replace after resupply");
    expect(taskStateWord("approved")).toBe("approved");
  });
});

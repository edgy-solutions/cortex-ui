/**
 * Mirror the HITL task store into synthetic task-artifacts in the canvas store,
 * so tasks ride the SAME timeline / global canvas / HUD rails as answers off the
 * single `currentArtifactId` selection signal. One effect, decoupled: it watches
 * `useHumanTaskStore.tasks` and reconciles `useCanvasStore`'s `task:`-prefixed
 * artifacts to match — the reconciler preserves any lazy-fetched review batch
 * across a task-state update, and drops a task-artifact when its task leaves.
 *
 * Mount once (App). Pending and resolved tasks both map; state lives on
 * `task_ref.task_state` (pending-is-a-state). A task this viewer decides stays in
 * the timeline at its chronological position FOR THIS PAGE'S LIFE ONLY. Tasks are
 * read from `GET /me/queue`, which lists open tasks (since 4000d92), so a reload
 * drops a decided one. No served read lists decided tasks; that is asked of Lane 1.
 */
import { useEffect, useRef } from "react";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";
import { useCanvasStore } from "@/store/useCanvasStore";
import { taskArchetype, taskToArtifact, TASK_ARTIFACT_PREFIX } from "@/lib/taskArtifact";
import { useTaskKindStore } from "@/store/useTaskKindStore";
import { fetchReviewBatch } from "@/api/client";

export function useTaskArtifactSync(): void {
  const tasks = useHumanTaskStore((s) => s.tasks);
  const reconcile = useCanvasStore((s) => s.reconcileTaskArtifacts);
  // The served menu decides each task's archetype, so a menu that arrives AFTER the tasks must re-map them.
  const byKind = useTaskKindStore((s) => s.byKind);
  useEffect(() => {
    reconcile(tasks.map((t) => taskToArtifact(t, undefined, byKind)));
  }, [tasks, reconcile, byKind]);

  // Lazy-load the review batch when a grouped-review task-card is SELECTED. The
  // task-artifact has no body until then (get_batch is authored per-approver, so
  // it isn't eagerly fetched for every task in the queue). On first selection,
  // fetch it and write the GROUPED_REVIEW component — the canvas card + full pane
  // then render the real review, and the reconciler preserves it thereafter.
  const currentId = useCanvasStore((s) => s.currentArtifactId);
  const fetching = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentId || !currentId.startsWith(TASK_ARTIFACT_PREFIX)) return;
    const st = useCanvasStore.getState();
    const art = st.artifacts.find((a) => a.id === currentId);
    if (!art?.task_ref) return;
    const tasksNow = useHumanTaskStore.getState().tasks;
    const task = tasksNow.find((t) => t.taskId === art.task_ref?.taskId) ?? { kind: art.task_ref.kind, declaration: undefined };
    if (taskArchetype(task, useTaskKindStore.getState().byKind) !== "GROUPED_REVIEW") return;
    if ((art.rendered_output?.components.length ?? 0) > 0) return; // already loaded
    const wf = art.task_ref.workflowId;
    if (!wf || fetching.current.has(currentId)) return;
    fetching.current.add(currentId);
    fetchReviewBatch(wf)
      .then((batch) => {
        useCanvasStore.getState().updateArtifact(
          currentId,
          { rendered_output: { components: [{ archetype: "GROUPED_REVIEW", batch }] } },
          "local:task_batch"
        );
      })
      .catch(() => {
        /* leave body empty — the card falls back to the task title */
      })
      .finally(() => fetching.current.delete(currentId));
  }, [currentId, byKind]);
}

const STATUS_WORDS: ReadonlySet<string> = new Set(["approved", "rejected", "acknowledged", "redriven", "expired"]);

/**
 * Settle a task once a decision on it is accepted (`useTaskAct`, TriageTaskCard, GroupedReviewTable), or a
 * 409 says it was already settled. `decision` is the verb the server accepted, or on a 409 the settled row's
 * own `decision`. It is what the state word draws (`taskStateWord`), so the timeline, the HUD and a card
 * opened again say what was decided, not a word cortex picked.
 *
 * `status` only has to stop being `pending`: that is the one value anything branches on. It is the decision
 * itself where the decision is one of the store's statuses (a triage task now settles `acknowledged` or
 * `redriven`, not `approved`). A declared verb outside that list (a maintenance disposition's
 * `replace_after_resupply`) keeps `approved` as the closed marker, and is not drawn while `decision` is held.
 *
 * The row stays in the timeline for this page's life only; see the header.
 */
export function markTaskResolvedByTaskId(taskId: string, decision?: string): void {
  const store = useHumanTaskStore.getState();
  const task = store.tasks.find((t) => t.taskId === taskId);
  if (task && task.status === "pending") {
    const status = decision !== undefined && STATUS_WORDS.has(decision) ? (decision as HumanTask["status"]) : "approved";
    store.upsertTask({ ...task, status, ...(decision ? { decision } : {}) });
  }
}

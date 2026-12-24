/**
 * HITL HumanTask queue store (Case 2 — workflow-ack).
 *
 * Holds the current user's pending HumanTasks. The ONLY feed is a snapshot of the per-viewer queue
 * (`GET /me/queue` with `GET /me/needs_you`, read together by `@/lib/humanTaskQueue` and applied by
 * `applyQueue`). There is no live writer: the direct read of the task table (an Electric shape) is gone,
 * so freshness is the sync's refresh, not a stream.
 *
 * The store also holds what the badge must show honestly: whether the first snapshot has landed
 * (`queueLoaded`), why the last refresh failed (`queueError`), the served per-kind counts
 * (`needsYou`), and a served delegation mark (`delegated`).
 */
import { create } from "zustand";
import type { HumanTask as WireHumanTask } from "@/api/generated/bff";

export interface HumanTask {
  id: string; // per-recipient projection row id
  taskId: string; // logical task id (Restate UserTask key)
  workflowId: string | null;
  audience: string; // e.g. "promotion:DATA_ENGINEERING"
  kind: string; // "workflow_ack" | "access_request"
  // The wire's `HumanTask.status`, a plain string. The producer writes `pending`, `superseded`, `timed_out`, or the
  // decision verb itself (one the task's declaration accepts; Lane 1, 2026-12-20). This was a closed union of six,
  // narrower than the fifteen in `@/api/types` and missing `superseded` and `timed_out`; the verbs are the
  // declaration's, so no list of them lives here. Only `pending` is load-bearing for queue filtering.
  status: WireHumanTask["status"];
  /**
   * THE VERB THE SERVER ACCEPTED, held by this page only. Written by `markTaskResolvedByTaskId` when
   * this viewer's act lands, or when a 409 names the settled row's decision. No served read carries
   * it (`/me/queue` lists open tasks only), so a reload loses it with the row.
   */
  decision?: string;
  title: string;
  summary: string;
  requestedBy: string;
  subjectRef: string | null;
  /** The case the task belongs to (`case_id`, architect ruling 2026-10-17): null when the row names none (the
   *  producer's honest absent, or ""). The KEY is absent on a row served before the column. Read by the decided
   *  -case sweep (`@/lib/decidedCaseSweep`), which re-reads the case of a task decided on this page. */
  caseId?: string | null;
  /** Set by the decided-case sweep when this row's case reads stage `failed` (architect via Chris, 2026-12-08: "A
   *  failed case keeps its card and shows the failure."). `workflow` is the name of the instance whose status is
   *  `failed`, verbatim, or null when none is named. Cleared when a later read gives another open stage. */
  caseFailure?: { workflow: string | null };
  /** Clearance-safe task payload (identifiers + reason, never notice content). Carries the
   *  triage card's `warnings` / `reason_code` — the WHY that makes a refusal actionable. */
  payload?: Record<string, unknown> | null;
  createdAt: number;
  /** Served on `/me/queue` rows. A row that does not carry it falls back to the `/task_kinds`
   *  registry (`fromKinds`) — the same declaration source either way. */
  declaration?: unknown;
}

/** The served counts: per kind in SERVED order, and the total (`GET /me/needs_you`). */
export interface NeedsYouCounts {
  counts: Record<string, number>;
  total: number;
}

/** A served delegation mark (`GET /me/queue` / `/me/needs_you` `delegated`). cortex never asks for one. */
export interface DelegationMarkView {
  delegated: boolean;
  delegator: string;
  delegate: string;
  expires_at: string;
  row_id: string;
  read_at: string;
}

/** One refresh's result: the list and the counts of the SAME moment. */
export interface QueueSnapshot {
  tasks: HumanTask[];
  needsYou: NeedsYouCounts;
  delegated: DelegationMarkView | null;
}

interface HumanTaskState {
  tasks: HumanTask[];

  /** Ticket counter, monotonic for the page's life: every snapshot request and every local write takes one. */
  seq: number;
  /** Row id → the `seq` of its last LOCAL write (`upsertTask`). */
  writtenAt: Record<string, number>;
  /** The ticket of the newest refresh whose outcome (snapshot OR failure) is applied. A refresh
   *  requested earlier that lands later is older than one already applied, and is ignored. */
  appliedSince: number;

  /** The first snapshot has applied. Until then nothing about the queue is known (not "empty"). */
  queueLoaded: boolean;
  /** Why the last refresh failed, or null. Rows are kept; the next success clears it. */
  queueError: string | null;
  /** The served counts of the last snapshot, or null before the first. */
  needsYou: NeedsYouCounts | null;
  /** The served delegation mark of the last snapshot, or null. */
  delegated: DelegationMarkView | null;

  /** A LOCAL write: this viewer's own resolution (`markTaskResolvedByTaskId`) and the ingest mock. */
  upsertTask: (task: HumanTask) => void;
  /** Call BEFORE requesting a snapshot; hand the result to `applyQueue` / `failQueue`. */
  beginSnapshot: () => number;
  // Reconcile the pending set, the counts and the delegation mark to ONE snapshot, in one write: the
  // list and the counts never come from different moments.
  //
  // THE SNAPSHOT IS AS OLD AS ITS REQUEST, NOT ITS RESPONSE. A task this viewer resolved locally after
  // `since` is newer than the snapshot, so the snapshot does not touch it; a task resolved before it
  // stays resolved (the server may still be listing it pending), as one row.
  applyQueue: (snapshot: QueueSnapshot, since: number) => void;
  /** A refresh requested at `since` failed: keep the rows, say why. An older failure is ignored. */
  failQueue: (message: string, since: number) => void;
  /** Remove these rows IF they are decided (a pending row is the queue's to keep or drop, never this). The
   *  decided-case sweep calls it once their case is no longer open; their cards leave the canvas with them. */
  dropDecidedTasks: (ids: readonly string[]) => void;
  /** Mark (or, with null, unmark) these rows' case as failed, IF they are decided. A pending row is never touched. No new
   *  state when nothing changes. The decided-case sweep calls it from the case it re-read. */
  markCaseFailure: (ids: readonly string[], failure: { workflow: string | null } | null) => void;
  /** Session purge: drop every task, count and error, and refuse any snapshot requested before this
   *  call, so a previous owner's in-flight response cannot repopulate the store after the purge. */
  reset: () => void;
}

// NB: the old inbox-drawer state (isInboxOpen/selectedTaskId/acting +
// their setters) was removed with the drawer — tasks are timeline citizens
// acted on from their canvas cards (ApprovalTaskCard / GroupedReviewTable),
// each of which holds its own in-flight state locally. This store is now just
// the task set + its reconcilers.
export const useHumanTaskStore = create<HumanTaskState>((set, get) => ({
  tasks: [],
  seq: 0,
  writtenAt: {},
  appliedSince: 0,
  queueLoaded: false,
  queueError: null,
  needsYou: null,
  delegated: null,

  upsertTask: (task) =>
    set((state) => {
      const seq = state.seq + 1;
      const writtenAt = { ...state.writtenAt, [task.id]: seq };
      const idx = state.tasks.findIndex((t) => t.id === task.id);
      if (idx === -1) return { tasks: [...state.tasks, task], seq, writtenAt };
      const next = state.tasks.slice();
      next[idx] = task;
      return { tasks: next, seq, writtenAt };
    }),

  // A ticket of its own, so two refreshes requested with no write between them are still ordered.
  beginSnapshot: () => {
    const seq = get().seq + 1;
    set({ seq });
    return seq;
  },

  applyQueue: (snapshot, since) =>
    set((state) => {
      if (since < state.appliedSince) return {};
      const newer = (id: string) => (state.writtenAt[id] ?? -1) > since;
      // Kept: anything written locally after the request (its state is newer), and every resolved row.
      // A row is resolved here only after the server ACCEPTED the act (`markTaskResolvedByTaskId`), and
      // the read side can lag, so a snapshot still listing it pending is lagging, not contradicting.
      const kept = state.tasks.filter((t) => newer(t.id) || t.status !== "pending");
      const keptIds = new Set(kept.map((t) => t.id));
      return {
        tasks: [...kept, ...snapshot.tasks.filter((t) => !newer(t.id) && !keptIds.has(t.id))],
        needsYou: snapshot.needsYou,
        delegated: snapshot.delegated,
        queueLoaded: true,
        queueError: null,
        appliedSince: since,
      };
    }),

  failQueue: (message, since) =>
    set((state) => (since < state.appliedSince ? {} : { queueError: message, appliedSince: since })),

  dropDecidedTasks: (ids) =>
    set((state) => {
      const drop = new Set(ids);
      const tasks = state.tasks.filter((t) => !(drop.has(t.id) && t.status !== "pending"));
      return tasks.length === state.tasks.length ? {} : { tasks };
    }),

  markCaseFailure: (ids, failure) =>
    set((state) => {
      const mark = new Set(ids);
      let changed = false;
      const tasks = state.tasks.map((t) => {
        if (!mark.has(t.id) || t.status === "pending") return t;
        if (failure === null) {
          if (!("caseFailure" in t)) return t;
          changed = true;
          const { caseFailure: _gone, ...rest } = t;
          void _gone;
          return rest;
        }
        if (t.caseFailure !== undefined && t.caseFailure.workflow === failure.workflow) return t;
        changed = true;
        return { ...t, caseFailure: { workflow: failure.workflow } };
      });
      return changed ? { tasks } : {};
    }),

  reset: () =>
    set((state) => ({
      tasks: [],
      writtenAt: {},
      seq: state.seq + 1,
      appliedSince: state.seq + 1,
      queueLoaded: false,
      queueError: null,
      needsYou: null,
      delegated: null,
    })),
}));

/** Pending tasks only — the inbox view. Selector helper for components. */
export const selectPendingTasks = (s: HumanTaskState): HumanTask[] =>
  s.tasks.filter((t) => t.status === "pending");

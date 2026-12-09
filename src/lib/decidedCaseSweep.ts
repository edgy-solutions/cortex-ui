/**
 * A CARD DECIDED IN CORTEX LEAVES THE CANVAS ONCE ITS CASE IS NO LONGER OPEN (architect via Chris, 2026-12-07:
 * "Build both: the bounded queue read with a visible failure, and the case re-read. A card decided in cortex
 * leaves the canvas once its case is no longer open.").
 *
 * WHY A SWEEP: `/me/queue` serves PENDING rows, so a task this viewer decided here is never served again, and
 * `applyQueue` keeps every decided row for the life of the page (the read side may lag the act). Nothing
 * re-read it: OpenDDIL's rehearsal (12-07) saw "the case stays listed as DONE until cortex is refreshed".
 *
 * WHAT IT DOES: for the decided rows that name a case (`caseId`), one `GET /cases/{case_id}` per case. When the
 * case's `stage` is `closed` (the producer's word for a terminal case), those decided rows are dropped and
 * `reconcileTaskArtifacts` takes their cards off the canvas. The decision's history stays with the case.
 *
 * WHAT KEEPS A CARD: every other answer. `running`, `attached` and `failed` are not `closed` (`case_projection`:
 * "closed when the case is terminal, else failed ... else attached ... else running"); a 404 cannot be told
 * from "not yours to read" and is never read as closed; a 503, a refused body, a read past the bound, or a BFF
 * too old to serve `stage` all say nothing about the case. A row with no `caseId` is not swept at all.
 *
 * BOUNDED like the queue read (`QUEUE_READ_TIMEOUT_MS`): a sweep in flight is joined, so a case read that never
 * answered would freeze every later sweep.
 */
import { fetchCase, type FetchCaseResult } from "@/lib/cases";
import { QUEUE_READ_TIMEOUT_MS } from "@/lib/queueReadBound";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";

/** The producer's `stage` for a terminal case (`case_projection.project_workflow_case`). The only one that drops. */
export const CASE_CLOSED_STAGE = "closed";

/** The producer's `stage` for a failed case. The row is kept and says so (architect via Chris, 2026-12-08). */
export const CASE_FAILED_STAGE = "failed";

/** The name of the first instance whose status is `failed` and that names its workflow; else null. Never invented. */
export function failedWorkflow(payload: unknown): string | null {
  const instances = (payload as { instances?: unknown } | null | undefined)?.instances;
  if (!Array.isArray(instances)) return null;
  for (const i of instances) {
    if (typeof i !== "object" || i === null || (i as { status?: unknown }).status !== "failed") continue;
    const def = (i as { definition?: unknown }).definition;
    const name = typeof def === "object" && def !== null ? (def as { name?: unknown }).name : undefined;
    if (typeof name === "string" && name !== "") return name;
  }
  return null;
}

/** The decided rows that name a case, grouped by case, in first-seen order. */
export function decidedByCase(tasks: readonly HumanTask[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.status === "pending" || typeof t.caseId !== "string" || t.caseId === "") continue;
    const ids = out.get(t.caseId);
    if (ids) ids.push(t.id);
    else out.set(t.caseId, [t.id]);
  }
  return out;
}

export interface DecidedCaseSweep {
  /** One sweep. A sweep in flight is joined. Resolves when every case read has answered or hit the bound. */
  run: () => Promise<void>;
  /** Unmount / token loss: nothing in flight may drop a row after this. */
  dispose: () => void;
}

type Read = (caseId: string) => Promise<FetchCaseResult>;

export function createDecidedCaseSweep(read: Read = fetchCase): DecidedCaseSweep {
  let disposed = false;
  let inflight: Promise<void> | null = null;

  const readBounded = (caseId: string): Promise<FetchCaseResult | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), QUEUE_READ_TIMEOUT_MS);
    });
    return Promise.race([read(caseId).catch(() => null), bound]).finally(() => clearTimeout(timer));
  };

  const run = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (inflight) return inflight;
    const groups = decidedByCase(useHumanTaskStore.getState().tasks);
    if (groups.size === 0) return Promise.resolve();
    const p: Promise<void> = Promise.all(
      [...groups].map(async ([caseId, ids]) => {
        const r = await readBounded(caseId);
        if (disposed || r === null || !r.ok) return;
        const stage = r.payload.stage;
        if (stage === CASE_CLOSED_STAGE) useHumanTaskStore.getState().dropDecidedTasks(ids);
        else if (stage === CASE_FAILED_STAGE) useHumanTaskStore.getState().markCaseFailure(ids, { workflow: failedWorkflow(r.payload) });
        else if (typeof stage === "string" && stage !== "") useHumanTaskStore.getState().markCaseFailure(ids, null);
      }),
    )
      .then(() => undefined)
      .finally(() => {
        if (inflight === p) inflight = null;
      });
    inflight = p;
    return p;
  };

  return {
    run,
    dispose: () => {
      disposed = true;
      inflight = null;
    },
  };
}

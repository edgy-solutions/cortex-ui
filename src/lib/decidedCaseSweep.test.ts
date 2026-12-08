/**
 * A CARD DECIDED IN CORTEX LEAVES ONCE ITS CASE IS NO LONGER OPEN (architect via Chris, 2026-12-07).
 *
 * The sweep over the store, with the case read injected (the shipping default is `fetchCase`; the end-to-end
 * arm through the real hooks and the real case read is `decidedCaseLeaves.e2e.test.tsx`). Fake timers, so a
 * read that never answers is a promise never settled and the bound is advanced to, not waited for.
 *
 * Stage words are the producer's closed list (`case_projection`: closed | failed | attached | running); every
 * other referent is invented (config names the case).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createDecidedCaseSweep, decidedByCase, CASE_CLOSED_STAGE } from "./decidedCaseSweep";
import { QUEUE_READ_TIMEOUT_MS } from "./queueReadBound";
import { humanTaskFromRow } from "./seedHumanTasks";
import { markTaskResolvedByTaskId } from "./useTaskArtifactSync";
import type { FetchCaseResult } from "./cases";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";

const task = (id: string, o: Partial<HumanTask> = {}): HumanTask => ({
  id, taskId: `wf-${id}:step`, workflowId: `wf-${id}`, audience: "widget_review:bench-3", kind: "widget_review",
  status: "approved", title: `widget ${id}`, summary: "", requestedBy: "", subjectRef: null, createdAt: 1,
  caseId: `case-${id}`, ...o,
});
const caseAt = (stage: string | undefined): FetchCaseResult => ({
  ok: true,
  payload: { subject_ref: "case-x", ...(stage === undefined ? {} : { stage }), instances: [] },
});
const ids = () => useHumanTaskStore.getState().tasks.map((t) => t.id).sort();
const seed = (...ts: HumanTask[]) => useHumanTaskStore.setState({ tasks: ts });
const never = () => new Promise<never>(() => {});

let sweep: ReturnType<typeof createDecidedCaseSweep>;
const read = vi.fn<(caseId: string) => Promise<FetchCaseResult>>();
beforeEach(() => {
  vi.useFakeTimers();
  useHumanTaskStore.getState().reset();
  read.mockReset();
  sweep = createDecidedCaseSweep(read);
});
afterEach(() => {
  sweep.dispose();
  vi.useRealTimers();
});

describe("a decided card whose case is closed leaves", () => {
  it("the producer's word for terminal is `closed`", () => {
    expect(CASE_CLOSED_STAGE).toBe("closed");
  });

  it("closed: the decided row is dropped, after one read of ITS case", async () => {
    seed(task("w1"), task("w2", { status: "pending" }));
    read.mockResolvedValueOnce(caseAt("closed"));
    await sweep.run();
    expect(read.mock.calls).toEqual([["case-w1"]]);
    expect(ids()).toEqual(["w2"]);
  });

  it("every decided status is swept, not only `approved`", async () => {
    seed(task("a", { status: "rejected" }), task("b", { status: "acknowledged" }), task("c", { status: "expired" }));
    read.mockResolvedValue(caseAt("closed"));
    await sweep.run();
    expect(read).toHaveBeenCalledTimes(3);
    expect(ids()).toEqual([]);
  });

  it("two rows on one case: one read, both leave; a second, open case keeps its row", async () => {
    seed(task("w1", { caseId: "case-shared" }), task("w2", { caseId: "case-shared" }), task("w3", { caseId: "case-open" }));
    read.mockImplementation(async (c) => caseAt(c === "case-shared" ? "closed" : "running"));
    await sweep.run();
    expect(read.mock.calls.map((c) => c[0]).sort()).toEqual(["case-open", "case-shared"]);
    expect(ids()).toEqual(["w3"]);
  });

  it("the real path: a row served with case_id, decided here, then its case closes", async () => {
    const row = humanTaskFromRow({
      id: "w9", task_id: "wf-w9:step", workflow_id: "wf-w9", audience: "a:B", kind: "widget_review",
      status: "pending", title: "t", summary: "", requested_by: "", subject_ref: null, payload: null,
      created_at: 1, case_id: "case-w9",
    })!;
    seed(row);
    markTaskResolvedByTaskId("wf-w9:step", "approved");
    expect(useHumanTaskStore.getState().tasks[0].status).toBe("approved");
    read.mockResolvedValueOnce(caseAt("closed"));
    await sweep.run();
    expect(read.mock.calls).toEqual([["case-w9"]]);
    expect(ids()).toEqual([]);
  });
});

describe("every other answer keeps the card", () => {
  for (const stage of ["running", "attached", "failed"]) {
    it(`stage ${stage}: kept`, async () => {
      seed(task("w1"));
      read.mockResolvedValueOnce(caseAt(stage));
      await sweep.run();
      expect(read).toHaveBeenCalledTimes(1);
      expect(ids()).toEqual(["w1"]);
    });
  }

  it("a BFF too old to serve `stage`: kept", async () => {
    seed(task("w1"));
    read.mockResolvedValueOnce(caseAt(undefined));
    await sweep.run();
    expect(read).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(["w1"]);
  });

  const refusals: FetchCaseResult[] = [
    { ok: false, reason: "not_found" },
    { ok: false, reason: "runner_unavailable" },
    { ok: false, reason: "sign_in_required" },
    { ok: false, reason: "http_0" },
    { ok: false, reason: "invalid_case_payload", detail: "instances is not an array" },
  ];
  for (const r of refusals) {
    it(`${r.ok ? "" : r.reason}: kept (it says nothing about the case)`, async () => {
      seed(task("w1"));
      read.mockResolvedValueOnce(r);
      await sweep.run();
      expect(read).toHaveBeenCalledTimes(1);
      expect(ids()).toEqual(["w1"]);
    });
  }

  it("a read that throws: kept, and the sweep settles", async () => {
    seed(task("w1"));
    read.mockRejectedValueOnce(new Error("boom"));
    await sweep.run();
    expect(ids()).toEqual(["w1"]);
  });

  it("a PENDING row on a closed case is the queue's: never read for, never dropped", async () => {
    seed(task("w1", { status: "pending" }));
    read.mockResolvedValue(caseAt("closed"));
    await sweep.run();
    expect(read).not.toHaveBeenCalled();
    expect(ids()).toEqual(["w1"]);
  });

  it("the store refuses too: dropDecidedTasks leaves a pending row with that id", () => {
    seed(task("w1", { status: "pending" }), task("w2"));
    useHumanTaskStore.getState().dropDecidedTasks(["w1", "w2"]);
    expect(ids()).toEqual(["w1"]);
  });

  it("a decided row that names no case is not swept (null, \"\", or no key)", async () => {
    const bare = task("w3");
    delete bare.caseId;
    seed(task("w1", { caseId: null }), task("w2", { caseId: "" }), bare);
    read.mockResolvedValue(caseAt("closed"));
    await sweep.run();
    expect(read).not.toHaveBeenCalled();
    expect(ids()).toEqual(["w1", "w2", "w3"]);
  });
});

describe("the sweep is bounded and ordered", () => {
  it("a case read that never answers: kept at the bound, and the next sweep asks again", async () => {
    seed(task("w1"));
    read.mockImplementationOnce(never);
    let done = false;
    void sweep.run().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS);
    expect(done, "the sweep had not settled at the bound").toBe(true);
    expect(ids()).toEqual(["w1"]);
    read.mockResolvedValueOnce(caseAt("closed"));
    await sweep.run();
    expect(read).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual([]);
  });

  it("a sweep in flight is joined: one read per case", async () => {
    seed(task("w1"));
    let land!: (r: FetchCaseResult) => void;
    read.mockImplementationOnce(() => new Promise((res) => { land = res; }));
    const first = sweep.run();
    const joined = sweep.run();
    expect(read).toHaveBeenCalledTimes(1);
    land(caseAt("closed"));
    await Promise.all([first, joined]);
    expect(ids()).toEqual([]);
  });

  it("disposed before the answer: nothing is dropped", async () => {
    seed(task("w1"));
    let land!: (r: FetchCaseResult) => void;
    read.mockImplementationOnce(() => new Promise((res) => { land = res; }));
    const p = sweep.run();
    sweep.dispose();
    land(caseAt("closed"));
    await p;
    expect(ids()).toEqual(["w1"]);
  });

  it("an answer in time leaves no timer behind", async () => {
    seed(task("w1"));
    read.mockResolvedValueOnce(caseAt("running"));
    await sweep.run();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the served case_id, read onto the row", () => {
  const base = {
    id: "r1", task_id: "wf-r1:step", workflow_id: "wf-r1", audience: "a:B", kind: "widget_review", status: "pending",
    title: "t", summary: "", requested_by: "", subject_ref: null, payload: null, created_at: 1,
  };
  it("a string: the case", () => {
    expect(humanTaskFromRow({ ...base, case_id: "case-r1" })!.caseId).toBe("case-r1");
  });
  it("\"\" (the producer's unset) and null: none", () => {
    expect(humanTaskFromRow({ ...base, case_id: "" })!.caseId).toBeNull();
    expect(humanTaskFromRow({ ...base, case_id: null })!.caseId).toBeNull();
  });
  it("a row served before the column: no key at all", () => {
    expect("caseId" in humanTaskFromRow(base)!).toBe(false);
  });
  it("decidedByCase groups decided rows by case, skipping pending and caseless", () => {
    const g = decidedByCase([
      task("a", { caseId: "c1" }), task("b", { caseId: "c1" }), task("c", { caseId: "c2", status: "pending" }),
      task("d", { caseId: null }),
    ]);
    expect([...g]).toEqual([["c1", ["a", "b"]]]);
  });
});

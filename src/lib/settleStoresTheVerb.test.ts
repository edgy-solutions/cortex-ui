/**
 * A SETTLED TASK STORES THE VERB THAT SETTLED IT, as the producer does (Lane 1, 2026-12-20: "THE DECISION IS THE
 * STATUS"; `resolve_task` writes the accepted verb into `status`).
 *
 * `markTaskResolvedByTaskId` used to keep `approved` for any verb outside a hand-held list of five, so a declared
 * verb such as a maintenance disposition's was stored as `approved`. The verbs are the declaration's (config names
 * the case), so no list of them may live here. Every verb below is invented except where a test says otherwise.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { markTaskResolvedByTaskId } from "./useTaskArtifactSync";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";

const row = (o: Partial<HumanTask> = {}): HumanTask => ({
  id: "row-1", taskId: "wf-1:step", workflowId: "wf-1", audience: "bench:3", kind: "bench_review",
  status: "pending", title: "t", summary: "", requestedBy: "", subjectRef: null, createdAt: 1, caseId: null, ...o,
});
const stored = () => useHumanTaskStore.getState().tasks[0];

beforeEach(() => useHumanTaskStore.setState({ tasks: [row()] }));

describe("settling an open task", () => {
  it("a verb no list in cortex has ever held is stored as itself, status and decision", () => {
    markTaskResolvedByTaskId("wf-1:step", "swap_the_bench");
    expect(stored()).toMatchObject({ status: "swap_the_bench", decision: "swap_the_bench" });
  });

  it("a verb the old list of five held is stored as itself too (the near side)", () => {
    markTaskResolvedByTaskId("wf-1:step", "acknowledged");
    expect(stored()).toMatchObject({ status: "acknowledged", decision: "acknowledged" });
  });

  it("with no verb held, `approved` stands in as the closed marker, and no decision key is written", () => {
    markTaskResolvedByTaskId("wf-1:step");
    expect(stored().status).toBe("approved");
    expect("decision" in stored()).toBe(false);
  });

  it("an empty verb is no verb: `approved`, and no decision key", () => {
    markTaskResolvedByTaskId("wf-1:step", "");
    expect(stored().status).toBe("approved");
    expect("decision" in stored()).toBe(false);
  });

  it("a `pending` verb never leaves the row open (the producer refuses it as a decision)", () => {
    markTaskResolvedByTaskId("wf-1:step", "pending");
    expect(stored().status).not.toBe("pending");
  });
});

describe("a task that is not open", () => {
  it("is left exactly as it was, whatever verb arrives", () => {
    const settled = row({ status: "timed_out" });
    useHumanTaskStore.setState({ tasks: [settled] });
    markTaskResolvedByTaskId("wf-1:step", "swap_the_bench");
    expect(stored()).toEqual(settled);
  });

  it("an unknown task id changes nothing", () => {
    markTaskResolvedByTaskId("wf-other:step", "swap_the_bench");
    expect(stored()).toEqual(row());
  });
});

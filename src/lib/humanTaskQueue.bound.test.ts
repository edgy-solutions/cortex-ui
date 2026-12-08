/**
 * THE QUEUE READ IS BOUNDED (architect via Chris, 2026-12-07: "the bounded queue read with a visible failure").
 *
 * A refresh in flight is JOINED by every later timed or tab-visible refresh. Before the bound, a read that never
 * answered froze every later refresh: no error, the last rows kept, and a task decided elsewhere stayed on the
 * canvas until the page was reloaded. Each arm drives the shipping `createQueueRefresher` with the two client
 * reads mocked, under fake timers, so "never answers" is a promise that is never settled.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const wire = vi.hoisted(() => ({ fetchMyQueue: vi.fn(), fetchNeedsYou: vi.fn() }));
vi.mock("@/api/client", () => wire);

import { createQueueRefresher, QUEUE_READ_TIMEOUT_MS, QUEUE_REFRESH_MS } from "./humanTaskQueue";
import { useHumanTaskStore } from "@/store/useHumanTaskStore";

const row = (id: string) => ({
  id, task_id: `t-${id}`, workflow_id: null, audience: "a:B", kind: "widget_review",
  status: "pending", title: `title ${id}`, summary: "", requested_by: "", subject_ref: null, payload: null,
  created_at: 1,
});
const queue = (ids: string[]) => ({ tasks: ids.map(row), email: null, delegated: null });
const needs = (total: number) => ({ counts: { widget_review: total }, total, email: null, delegated: null });
const never = () => new Promise<never>(() => {});
const ids = () => useHumanTaskStore.getState().tasks.map((t) => t.id).sort();
const error = () => useHumanTaskStore.getState().queueError;
/** Has `p` settled by now? Asked, not awaited: a refresh that never settles is the defect, and must read as one. */
const settledYet = async (p: Promise<unknown>) => {
  let done = false;
  void p.then(() => { done = true; }, () => { done = true; });
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

let refresher: ReturnType<typeof createQueueRefresher>;
beforeEach(() => {
  vi.useFakeTimers();
  useHumanTaskStore.getState().reset();
  wire.fetchMyQueue.mockReset();
  wire.fetchNeedsYou.mockReset();
  refresher = createQueueRefresher();
});
afterEach(() => {
  refresher.dispose();
  vi.useRealTimers();
});

/** A good snapshot of `ids`, landed. */
const land = async (list: string[]) => {
  wire.fetchMyQueue.mockResolvedValueOnce(queue(list));
  wire.fetchNeedsYou.mockResolvedValueOnce(needs(list.length));
  await refresher.refresh();
};

describe("a queue read that never answers", () => {
  it("is under the refresh interval, so one stall costs one tick", () => {
    expect(QUEUE_READ_TIMEOUT_MS).toBeGreaterThan(0);
    expect(QUEUE_READ_TIMEOUT_MS).toBeLessThan(QUEUE_REFRESH_MS);
  });

  it("fails at the bound: the error names the stall, the rows already read are kept", async () => {
    await land(["kept"]);
    wire.fetchMyQueue.mockImplementationOnce(never);
    wire.fetchNeedsYou.mockResolvedValueOnce(needs(1));
    const settled = refresher.refresh();
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS);
    expect(await settledYet(settled), "the refresh had not settled at the bound").toBe(true);
    expect(error()).toBe(`the task list did not answer within ${QUEUE_READ_TIMEOUT_MS / 1000} s`);
    expect(ids()).toEqual(["kept"]);
    expect(useHumanTaskStore.getState().queueLoaded).toBe(true);
  });

  it("the other read stalling fails it the same way", async () => {
    wire.fetchMyQueue.mockResolvedValueOnce(queue(["a"]));
    wire.fetchNeedsYou.mockImplementationOnce(never);
    const settled = refresher.refresh();
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS);
    expect(await settledYet(settled), "the refresh had not settled at the bound").toBe(true);
    expect(error()).not.toBeNull();
    expect(useHumanTaskStore.getState().queueLoaded).toBe(false);
  });

  it("is still JOINED before the bound: no second pair of requests, no error yet", async () => {
    wire.fetchMyQueue.mockImplementationOnce(never);
    wire.fetchNeedsYou.mockImplementationOnce(never);
    void refresher.refresh();
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS - 1);
    void refresher.refresh();
    expect(wire.fetchMyQueue).toHaveBeenCalledTimes(1);
    expect(error()).toBeNull();
  });

  it("does not freeze the next refresh: after the bound a later one asks again, and its answer stands", async () => {
    await land(["decided-elsewhere", "still-open"]);
    wire.fetchMyQueue.mockImplementationOnce(never);
    wire.fetchNeedsYou.mockImplementationOnce(never);
    void refresher.refresh();
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS);
    expect(error()).not.toBeNull();
    // The next timed refresh: NOT forced, so it would have joined the stalled read forever.
    wire.fetchMyQueue.mockResolvedValueOnce(queue(["still-open"]));
    wire.fetchNeedsYou.mockResolvedValueOnce(needs(1));
    await refresher.refresh();
    expect(wire.fetchMyQueue).toHaveBeenCalledTimes(3);
    expect(ids()).toEqual(["still-open"]);
    expect(error()).toBeNull();
  });

  it("a stalled read that answers AFTER the bound changes nothing", async () => {
    await land(["kept"]);
    let lateQ!: (v: unknown) => void;
    wire.fetchMyQueue.mockImplementationOnce(() => new Promise((res) => { lateQ = res; }));
    wire.fetchNeedsYou.mockResolvedValueOnce(needs(9));
    void refresher.refresh();
    await vi.advanceTimersByTimeAsync(QUEUE_READ_TIMEOUT_MS);
    const failed = error();
    lateQ(queue(["ghost"]));
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual(["kept"]);
    expect(error()).toBe(failed);
  });
});

describe("a queue read that answers in time", () => {
  it("applies, sets no error, and leaves no timer behind", async () => {
    await land(["a", "b"]);
    expect(ids()).toEqual(["a", "b"]);
    expect(error()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a failure inside the bound keeps the server's own words, not the stall sentence", async () => {
    wire.fetchMyQueue.mockRejectedValueOnce(Object.assign(new Error("Request failed with status code 503"), {
      response: { status: 503, data: { detail: { message: "the authorizer cannot be asked" } } },
    }));
    wire.fetchNeedsYou.mockResolvedValueOnce(needs(0));
    await refresher.refresh();
    expect(error()).toBe("the authorizer cannot be asked");
    expect(vi.getTimerCount()).toBe(0);
  });
});

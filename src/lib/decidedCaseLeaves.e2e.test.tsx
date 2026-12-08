/**
 * END TO END: A CARD DECIDED IN CORTEX LEAVES THE CANVAS ONCE ITS CASE IS CLOSED, WITHOUT A PAGE REFRESH
 * (architect via Chris, 2026-12-07; OpenDDIL rehearsal 1: "the case stays listed as DONE until cortex is refreshed").
 *
 * The real hooks are mounted (`useHumanTaskSync`, `useTaskArtifactSync`); the queue goes through the real client
 * to the axios adapter (as `useHumanTaskSync.test.tsx`), the case through the real `fetchCase` to a stubbed global
 * `fetch`. The subject is the CANVAS: the task's artifact in `useCanvasStore`, which is what draws the card.
 *
 * Invented referents (config names the case); the stage words are the producer's.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

const h = vi.hoisted(() => ({
  log: [] as string[],
  queueRows: [] as unknown[],
  stage: "running" as string,
}));

vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>();
  const real = mod.default;
  const realCreate = real.create.bind(real);
  const capture: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const url = String(config.url).split("?")[0];
    h.log.push(`${String(config.method).toUpperCase()} ${url}`);
    const data = url.endsWith("/me/queue")
      ? { tasks: h.queueRows, email: null, delegated: null }
      : url.endsWith("/me/needs_you")
        ? { counts: {}, total: h.queueRows.length, email: null, delegated: null }
        : {};
    return { data, status: 200, statusText: "OK", headers: {}, config };
  };
  const wrapped = Object.assign(Object.create(real), {
    create: (cfg?: Parameters<typeof real.create>[0]) => {
      const inst = realCreate(cfg);
      inst.defaults.adapter = capture;
      return inst;
    },
  });
  return { ...mod, default: wrapped };
});
vi.mock("react-oidc-context", () => ({
  useAuth: () => ({ isAuthenticated: true, user: { access_token: "tok" } }),
}));
vi.mock("@electric-sql/client", () => ({
  ShapeStream: class {
    subscribe() {
      return () => {};
    }
  },
}));

import { useHumanTaskSync } from "@/hooks/useHumanTaskSync";
import { useTaskArtifactSync, markTaskResolvedByTaskId } from "./useTaskArtifactSync";
import { QUEUE_REFRESH_MS } from "./humanTaskQueue";
import { taskArtifactId } from "./taskArtifact";
import { useHumanTaskStore } from "@/store/useHumanTaskStore";
import { useCanvasStore } from "@/store/useCanvasStore";

const ROW = {
  id: "row-w1", task_id: "wf-w1:choose", workflow_id: "wf-w1", audience: "widget_review:bench-3",
  kind: "widget_review", status: "pending", title: "Widget W-7: choose", summary: "", requested_by: "",
  subject_ref: "widget:W-7", payload: null, created_at: 1_700_000_000_000, case_id: "case-widget-7",
};
const CARD = taskArtifactId(ROW.id);
const onCanvas = () => useCanvasStore.getState().artifacts.some((a) => a.id === CARD);
const caseReads = () => h.log.filter((l) => l.startsWith("FETCH ")).map((l) => l.slice(6));

beforeEach(() => {
  vi.useFakeTimers();
  h.log.length = 0;
  h.queueRows = [ROW];
  h.stage = "running";
  useHumanTaskStore.getState().reset();
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    h.log.push(`FETCH ${new URL(String(url), "http://x").pathname}`);
    const body = { subject_ref: "case-widget-7", stage: h.stage, instances: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const mount = async () => {
  renderHook(() => {
    useHumanTaskSync();
    useTaskArtifactSync();
  });
  await vi.advanceTimersByTimeAsync(0);
};
/** This viewer decides it here; the server stops listing it (it is no longer pending). */
const decideHere = async () => {
  markTaskResolvedByTaskId(ROW.task_id, "approved");
  h.queueRows = [];
  await vi.advanceTimersByTimeAsync(0);
};

describe("a task decided in cortex, then its case closes", () => {
  it("the card leaves the canvas on the next tick, with no reload", async () => {
    await mount();
    expect(onCanvas(), "the card never drew: the subject is missing").toBe(true);
    await decideHere();
    expect(onCanvas(), "decided here: still shown, as decided").toBe(true);

    // The case is still open: a tick reads it and keeps the card.
    await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS);
    expect(caseReads()).toEqual(["/cases/case-widget-7"]);
    expect(onCanvas()).toBe(true);

    // Released elsewhere: the case is closed. The next tick takes the card off.
    h.stage = "closed";
    await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS);
    expect(caseReads()).toHaveLength(2);
    expect(onCanvas()).toBe(false);
    expect(useHumanTaskStore.getState().tasks).toEqual([]);

    // Gone stays gone: nothing is left to read.
    await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS);
    expect(caseReads()).toHaveLength(2);
  });

  it("a case that stays open keeps the decided card, tick after tick", async () => {
    await mount();
    await decideHere();
    await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS * 3);
    expect(caseReads()).toHaveLength(3);
    expect(onCanvas()).toBe(true);
  });

  it("the tab turning visible after a long while sweeps too (a background tab's timers are throttled)", async () => {
    await mount();
    await decideHere();
    h.stage = "closed";
    // The clock moves past the interval WITHOUT the timer firing: only the visibility path can read the case.
    vi.setSystemTime(Date.now() + QUEUE_REFRESH_MS + 1);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(caseReads()).toEqual(["/cases/case-widget-7"]);
    expect(onCanvas()).toBe(false);
  });

  it("while it is pending, no case is read (the queue owns a pending card)", async () => {
    await mount();
    await vi.advanceTimersByTimeAsync(QUEUE_REFRESH_MS * 2);
    expect(caseReads()).toEqual([]);
    expect(onCanvas()).toBe(true);
  });
});

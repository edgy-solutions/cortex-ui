/**
 * A RUNNING STEP'S COUNTER KEEPS COUNTING WHEN THE STAGE EVENT CARRIES `elapsed_ms`.
 *
 * iagent #1012 (build-linux, draft at fd4156d2) sends `elapsed_ms` on every `pipeline_stage` event:
 * ms from the start of the stream to the event, a point in time. ThinkingCard's counter used to draw
 * a served number in place of its own count, so once #1012 rolls, a step's counter would stop at the
 * moment the step started, through retrievals of 100 s and more (architect, 2026-12-28, via Chris).
 *
 * The frames are #1012's own wire form: `_stage` at fd4156d2 writes
 * `json.dumps({"kind", "status", ["detail"], ["elapsed_ms"]})` under `event: pipeline_stage`, and its
 * routed-path test asserts `understanding started` at 0. Each frame goes through the real `parseSSE`,
 * the real stream handler in `useInterviewAgent`, the real store and the real ThinkingCard. Only the
 * transport's socket is mocked, and only Date and the interval are faked.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, renderHook, act, cleanup } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useInterviewStore } from "@/store/useInterviewStore";
import { useCanvasStore } from "@/store/useCanvasStore";
import { usePersonaStore } from "@/store/usePersonaStore";
import { parseSSE } from "@/api/client";
import { useInterviewAgent } from "@/hooks/useInterviewAgent";
import { ThinkingCard } from "./ThinkingCard";

const transport = vi.hoisted(() => ({ onEvent: null as ((e: unknown) => void) | null }));

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  streamInterviewResponse: (_req: unknown, onEvent: (e: unknown) => void) =>
    new Promise<void>(() => {
      transport.onEvent = onEvent;
    }),
  healthCheck: async () => true,
}));

/** One `pipeline_stage` frame as #1012's `_stage` writes it (Python json.dumps spacing). */
const stage = (kind: string, status: string, elapsedMs?: number) =>
  elapsedMs === undefined
    ? `{"kind": "${kind}", "status": "${status}"}`
    : `{"kind": "${kind}", "status": "${status}", "elapsed_ms": ${elapsedMs}}`;

function send(data: string) {
  const parsed = parseSSE("pipeline_stage", data);
  expect(parsed).not.toBeNull();
  act(() => {
    transport.onEvent!(parsed);
  });
}

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, children);

/** The card on the live turn's steps, re-read from the store on every change. */
function LiveCard() {
  const steps = useInterviewStore(
    (s) => s.messages.filter((m) => m.role === "agent").at(-1)?.thinkingSteps,
  );
  return <ThinkingCard steps={steps ?? []} />;
}

async function startTurn() {
  const hook = renderHook(() => useInterviewAgent(), { wrapper });
  const card = render(<LiveCard />);
  await act(async () => {
    hook.result.current.sendMessage("what is the burn rate on lot 4?");
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
  expect(transport.onEvent).not.toBeNull();
  return card.container;
}

/** Every counter drawn, in row order. */
const counters = (c: HTMLElement) =>
  Array.from(c.querySelectorAll("[data-step-elapsed]")).map((e) => e.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-12-28T12:00:00Z") });
  usePersonaStore.setState({ entitlements: { user_id: "u", source: "topaz", default: null, cells: [] }, entitlementsError: null, entitlementsLoading: false, selectedPersona: null, selectedDomains: [] } as never);
  window.localStorage.clear();
  window.sessionStorage.clear();
  useInterviewStore.getState().reset();
  useCanvasStore.getState().clearCanvas();
  transport.onEvent = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ThinkingCard counts a running step even when its stage event carries elapsed_ms", () => {
  it("parseSSE keeps the served number (it is stored, just not drawn)", () => {
    expect(parseSSE("pipeline_stage", stage("retrieving", "started", 3000))).toEqual({
      type: "pipeline_stage",
      kind: "retrieving",
      status: "started",
      detail: undefined,
      elapsed_ms: 3000,
    });
  });

  it("a served 0 at the start does not pin the first step at <1s", async () => {
    const c = await startTurn();
    send(stage("understanding", "started", 0));
    tick(3000);
    expect(counters(c)).toEqual(["3s"]);
  });

  it("a 100-second retrieval counts past the number its started event carried", async () => {
    const c = await startTurn();
    send(stage("understanding", "started", 0));
    tick(3000);
    send(stage("understanding", "completed", 3000));
    send(stage("retrieving", "started", 3000));
    tick(100_000);
    // One running step, one counter, counting from when ITS started event arrived.
    expect(counters(c)).toEqual(["1m 40s"]);
    tick(5000);
    expect(counters(c)).toEqual(["1m 45s"]);
    send(stage("retrieving", "completed", 108_000));
    expect(counters(c)).toEqual([]);
  });

  it("a stream that sends no number counts the same way (the near side)", async () => {
    const c = await startTurn();
    send(stage("understanding", "started"));
    tick(42_000);
    expect(counters(c)).toEqual(["42s"]);
  });
});

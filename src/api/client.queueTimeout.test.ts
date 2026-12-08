/**
 * THE QUEUE READS CANCEL THEIR SOCKET, AFTER THE REFRESHER HAS SPOKEN (architect via Chris, 2026-12-07: "the
 * bounded queue read with a visible failure").
 *
 * `createQueueRefresher` settles a refresh at `QUEUE_READ_TIMEOUT_MS` with its own sentence (sealed in
 * `humanTaskQueue.bound.test.ts`, where the client is mocked, so it cannot see this side). Here the two client
 * reads go through the real axios pipeline (adapter capture, as in `client.requestSeal.test.ts`) and must carry a
 * socket timeout: finite, so a stalled connection is released, and LATER than the bound, so the person reads
 * "did not answer within …", never axios's "timeout of …ms exceeded".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

const { seen } = vi.hoisted(() => ({ seen: [] as InternalAxiosRequestConfig[] }));

vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>();
  const real = mod.default;
  const realCreate = real.create.bind(real);
  const capture: AxiosAdapter = async (config) => {
    seen.push(config);
    return { data: {}, status: 200, statusText: "OK", headers: {}, config };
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

import * as client from "./client";
import { QUEUE_READ_TIMEOUT_MS } from "@/lib/queueReadBound";

beforeEach(() => {
  seen.length = 0;
});

describe.each([
  ["fetchMyQueue", "/me/queue", () => client.fetchMyQueue()],
  ["fetchNeedsYou", "/me/needs_you", () => client.fetchNeedsYou()],
] as const)("%s", (_name, route, run) => {
  it("sends a socket timeout that is finite and later than the refresher's bound", async () => {
    await run();
    expect(seen).toHaveLength(1);
    // The subject: the captured request IS this read, else the timeout belongs to something else.
    expect(String(seen[0].url)).toContain(route);
    const t = seen[0].timeout;
    expect(typeof t).toBe("number");
    expect(t!).toBeGreaterThan(QUEUE_READ_TIMEOUT_MS);
    expect(t!).toBeLessThan(QUEUE_READ_TIMEOUT_MS * 2);
  });
});

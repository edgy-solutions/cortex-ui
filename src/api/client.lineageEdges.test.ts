import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

/**
 * `POST /canvas/lineage_edges` on the wire, through the real `fetchLineageEdges` and a stand-in axios adapter.
 *
 * The replies are the producer's own literals, from invincible-agent #1028 at fdea866f,
 * `agent_fleet/datahub_wrapper/main.py`, route `lineage_edges`. The gateway returns Engine D's body as is.
 * A failed read is `{edges: [], error: "lineage_unavailable"}`; a read that found nothing is `{edges: []}`.
 * Those two must never come out of the reader looking the same.
 */
const h = vi.hoisted(() => ({
  seen: [] as unknown[],
  reply: { status: 200, data: {} as unknown } as { status: number; data: unknown },
}));

vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>();
  const real = mod.default;
  const realCreate = real.create.bind(real);
  const adapter: AxiosAdapter = async (config) => {
    h.seen.push(config);
    const res = { data: h.reply.data, status: h.reply.status, statusText: "", headers: {}, config };
    if (h.reply.status >= 400) throw new mod.AxiosError("refused", String(h.reply.status), config, null, res);
    return res;
  };
  const wrapped = Object.assign(Object.create(real), {
    create: (cfg?: Parameters<typeof real.create>[0]) => {
      const inst = realCreate(cfg);
      inst.defaults.adapter = adapter;
      return inst;
    },
  });
  return { ...mod, default: wrapped };
});

import { fetchLineageEdges, readLineageReply } from "./client";

const subjects = [
  { answer_id: "a1", urn: "urn:li:dataset:a" },
  { answer_id: "a2", urn: "urn:li:dataset:b" },
];
const edge = { from: "a1", to: "a2", kind: "lineage", directed: true };
const last = () => h.seen.at(-1) as InternalAxiosRequestConfig;

beforeEach(() => {
  h.seen.length = 0;
  h.reply = { status: 200, data: { edges: [] } };
});

describe("fetchLineageEdges: a failed read is a failure, never an empty graph", () => {
  it("the producer's failed read reads as a failure carrying its code, and no edges", async () => {
    h.reply = { status: 200, data: { edges: [], error: "lineage_unavailable" } };
    expect(await fetchLineageEdges(subjects)).toEqual({ ok: false, error: "lineage_unavailable" });
  });

  it("the producer's read that found nothing reads as ok with no edges: the control for the case above", async () => {
    h.reply = { status: 200, data: { edges: [] } };
    expect(await fetchLineageEdges(subjects)).toEqual({ ok: true, edges: [] });
  });

  it("a read that found edges reads as ok with every edge, in order", async () => {
    h.reply = { status: 200, data: { edges: [edge, { ...edge, from: "a2", to: "a1" }] } };
    expect(await fetchLineageEdges(subjects)).toEqual({ ok: true, edges: [edge, { ...edge, from: "a2", to: "a1" }] });
  });

  it("a refused request (503) is a failure, not an empty graph", async () => {
    h.reply = { status: 503, data: { detail: "x" } };
    expect(await fetchLineageEdges(subjects)).toEqual({ ok: false, error: "request_failed" });
  });

  it("one POST to /canvas/lineage_edges, carrying the subjects", async () => {
    await fetchLineageEdges(subjects);
    expect(h.seen).toHaveLength(1);
    expect(last().method).toBe("post");
    expect(String(last().url)).toMatch(/\/canvas\/lineage_edges$/);
    expect(JSON.parse(String(last().data))).toEqual({ subjects });
  });
});

describe("readLineageReply: what counts as a failure", () => {
  it("ANY non-empty error is a failure, a code nobody has written yet included, even beside edges", () => {
    expect(readLineageReply({ edges: [edge], error: "some_future_code" })).toEqual({ ok: false, error: "some_future_code" });
  });
  it("an error that is not a string is still a failure: an object, true, 0, false", () => {
    for (const error of [{ code: "x" }, true, 0, false, []]) {
      expect(readLineageReply({ edges: [], error })).toEqual({ ok: false, error: "malformed_error" });
    }
  });
  it("an absent or null error is no error", () => {
    expect(readLineageReply({ edges: [edge] })).toEqual({ ok: true, edges: [edge] });
    expect(readLineageReply({ edges: [edge], error: null })).toEqual({ ok: true, edges: [edge] });
  });
  it("an empty or blank error is no error", () => {
    expect(readLineageReply({ edges: [edge], error: "" })).toEqual({ ok: true, edges: [edge] });
    expect(readLineageReply({ edges: [], error: "  " })).toEqual({ ok: true, edges: [] });
  });
  it("a reply with no edges list is malformed, not a read that found nothing", () => {
    expect(readLineageReply({})).toEqual({ ok: false, error: "malformed_reply" });
    expect(readLineageReply({ edges: null })).toEqual({ ok: false, error: "malformed_reply" });
    expect(readLineageReply(null)).toEqual({ ok: false, error: "malformed_reply" });
    expect(readLineageReply("edges")).toEqual({ ok: false, error: "malformed_reply" });
  });
});

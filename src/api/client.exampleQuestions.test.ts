import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

/**
 * `GET /example_questions` (invincible-agent #754) on the wire: the path, the SAME cell the ask sends (both keys or
 * neither, domains as a REPEATED key), a served refusal read as `refused`, a bare outage as null. The URL is built
 * by axios's own serializer from the captured request config, as client.askableCell.test.ts does.
 *
 * The ready body is BUILT from the producer's shipped file (fixtures/captures/2026-12-10-example-questions-built-
 * from-producer-dae054f7.json, its `origin` says how); the route is not deployed, so no capture exists yet.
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

import axios from "axios";
import { fetchExampleQuestions } from "./client";

const built = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../fixtures/captures/2026-12-10-example-questions-built-from-producer-dae054f7.json"), "utf8"),
) as { body: { examples: { question: string; verb: string; engine: string }[] } & Record<string, unknown> };

const last = () => h.seen.at(-1) as InternalAxiosRequestConfig;
const url = () => axios.getUri(last());

beforeEach(() => {
  h.seen.length = 0;
  h.reply = { status: 200, data: built.body };
});

describe("fetchExampleQuestions: the request", () => {
  it("one GET to /example_questions, and with no cell neither key is sent", async () => {
    await fetchExampleQuestions();
    expect(h.seen).toHaveLength(1);
    expect(last().method).toBe("get");
    expect(new URL(url(), "http://x").pathname.endsWith("/example_questions")).toBe(true);
    expect(url()).not.toContain("active_persona");
    expect(url()).not.toContain("active_domains");
  });
  it("a cell: both keys, the domains a REPEATED key, never active_domains[]", async () => {
    await fetchExampleQuestions({ active_persona: "p", active_domains: ["a", "b"] });
    const u = url();
    expect(u).toContain("active_persona=p");
    expect(u).toContain("active_domains=a&active_domains=b");
    expect(u).not.toContain("%5B");
    expect(u).not.toContain("[");
  });
});

describe("fetchExampleQuestions: what comes back", () => {
  it("the body built from the producer's file reads ready: every example, in served order, nothing extra", async () => {
    // Preconditions: the fixture is the producer's five, all of one engine.
    expect(built.body.examples).toHaveLength(5);
    const r = await fetchExampleQuestions();
    expect(r?.kind).toBe("ready");
    if (r?.kind !== "ready") return;
    expect(r.rows.map((x) => x.question)).toEqual(built.body.examples.map((e) => e.question));
    expect(r.rows.map((x) => x.verb)).toEqual(built.body.examples.map((e) => e.verb));
    expect(r.rows.map((x) => x.engine)).toEqual(built.body.examples.map((e) => e.engine));
    expect(r.unreadableRows).toBe(0);
    expect(r.invalid).toEqual([]);
  });
  it("a 403 the server SAID is refused, with its words and code, never null or an empty list", async () => {
    h.reply = { status: 403, data: { detail: { error: "cell_not_entitled", message: "That cell is not yours." } } };
    const r = await fetchExampleQuestions({ active_persona: "p", active_domains: ["z"] });
    expect(r).toEqual({ kind: "refused", refusal: { status: 403, code: "cell_not_entitled", reason: "That cell is not yours." } });
  });
  it("a bare 502 is unreachable (null), not a refusal", async () => {
    h.reply = { status: 502, data: "" };
    expect(await fetchExampleQuestions()).toBeNull();
  });
});

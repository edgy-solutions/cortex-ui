/**
 * THE LIVE CANVAS SETTINGS, ON THE REAL CALLS. No `setCanvasTransport` anywhere in this file: the seam's
 * DEFAULT is what runs, so this file fails wherever production would leave the bar unwired (until this
 * commit the default was `null`, nothing set it, and the bar never drew live).
 *
 * The network is stubbed at the bottom only: the axios adapter of the shared `api` instance in
 * src/api/client.ts. `readCanvasSettings` / `changeCanvasSetting`, the transport, `readCanvasNow` /
 * `requestCanvasChange`, the store and the real CanvasSettingsBar inside the real GlobalCanvasStage are the
 * code that ships. The client functions the stage calls for OTHER routes (lineage, the canvas list and its
 * save, answer bodies) are mocked as the stage's own test mocks them; the two settings calls are not.
 *
 * ⚠ THE WIRE IS THE PROPOSAL, NOT THE PRODUCER. invincible-agent origin/master 80265a59 (2026-12-15) serves
 * no canvas settings route. The routes and bodies here are #666 17.8.1 (Proposed, not built), composed by
 * src/lib/canvasSettings.fixtures.ts; the change's PATH is cortex's proposal, because 17.8.1 names none.
 * When the producer serves the routes, this file is re-pointed at a capture of them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";

type Reply = { status: number; data: unknown } | "network";
const h = vi.hoisted(() => ({
  seen: [] as { method: string; url: string; body: unknown }[],
  get: { status: 200, data: null as unknown } as { status: number; data: unknown } | "network",
  post: { status: 200, data: null as unknown } as { status: number; data: unknown } | "network",
}));

vi.mock("axios", async (importOriginal) => {
  const mod = await importOriginal<typeof import("axios")>();
  const real = mod.default;
  const realCreate = real.create.bind(real);
  const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
    const method = String(config.method ?? "get").toLowerCase();
    const url = String(config.url ?? "");
    h.seen.push({ method, url, body: typeof config.data === "string" ? JSON.parse(config.data) : config.data });
    const reply: Reply = /\/settings$/.test(url) ? (method === "post" ? h.post : h.get) : { status: 404, data: { detail: "not stubbed" } };
    if (reply === "network") throw new mod.AxiosError("Network Error", "ERR_NETWORK", config);
    const res = { data: reply.data, status: reply.status, statusText: "", headers: {}, config };
    if (reply.status >= 400) throw new mod.AxiosError("refused", String(reply.status), config, null, res);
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

vi.mock("@/components/elicitation/AskedSection", () => ({ AskedSection: () => null }));
vi.mock("@/components/AgenticCanvas/AnswerBody", () => ({ AnswerBody: () => null }));
vi.mock("@/components/AgenticCanvas/CanvasPane", () => ({ CanvasPane: () => null }));
vi.mock("@/components/AgenticCanvas/DockBar", () => ({ DockBar: () => null }));
vi.mock("@/components/AgenticCanvas/PlanningChrome", () => ({ PlanningChrome: () => null }));
vi.mock("@/components/AgenticCanvas/CanvasExportButton", () => ({ CanvasExportButton: () => null }));
vi.mock("@/components/AgenticCanvas/StageCard", () => ({
  StageCard: ({ artifact }: { artifact: { id: string } }) => <div data-stage-card={artifact.id} />,
}));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<object>()),
  fetchLineageEdges: vi.fn().mockResolvedValue([]),
  fetchCanvases: vi.fn().mockResolvedValue([]),
  saveCanvases: vi.fn().mockResolvedValue(undefined),
  fetchAnswerBody: vi.fn().mockResolvedValue(null),
}));

import { GlobalCanvasStage } from "@/components/AgenticCanvas/GlobalCanvasStage";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";
import { LIVE_CANVAS_TRANSPORT, getCanvasTransport } from "@/lib/canvasTransport";
import { REF_A, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";
import { changeCanvasSetting, readCanvasSettings } from "@/api/client";

const PATH = "/me/canvases/walk/settings";
const art = (id: string) =>
  ({ id, question_text: `question ${id}`, summary: "", routing: null, rendered_output: { archetype: "MULTI_SERIES", components: [{ archetype: "MULTI_SERIES", rows: [] }] } }) as unknown as ReturnType<typeof useCanvasStore.getState>["artifacts"][number];

const settingsCalls = (method: string) => h.seen.filter((s) => s.method === method && /\/settings$/.test(s.url));
const select = (c: HTMLElement) => c.querySelector<HTMLSelectElement>('[data-canvas-settings-bar="walk"] select');

async function mounted() {
  const { container } = render(<GlobalCanvasStage />);
  await waitFor(() => expect(select(container), "the bar drew the served setting").not.toBeNull());
  return container;
}

beforeEach(() => {
  h.seen.length = 0;
  h.get = { status: 200, data: servedState() };
  h.post = { status: 200, data: servedState() };
  localStorage.setItem("cortex.canvasSettings", "1");
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 700 });
  vi.stubGlobal("ResizeObserver", class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { this.cb(); } disconnect() {} unobserve() {} });
  // NO canvas state seeded: what the bar draws comes from the read.
  useCanvasStore.setState({ artifacts: [art("c1"), art("c2")], currentArtifactId: null, canvasDrawn: {}, canvasState: {}, canvasError: {} });
  useStageStore.setState({ canvases: [{ id: "walk", name: "walk", items: [{ id: "c1", x: 0, y: 0 }, { id: "c2", x: 400, y: 0 }] }], view: "walk" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the canvas settings bar runs on the real calls, with no transport set", () => {
  it("the default transport is the live one", () => {
    expect(getCanvasTransport()).toBe(LIVE_CANVAS_TRANSPORT);
  });

  it("on mount: ONE GET of the settings route, and the bar draws the served setting", async () => {
    const c = await mounted();
    expect(settingsCalls("get").map((s) => s.url)).toEqual([PATH]);
    expect(settingsCalls("post")).toEqual([]);
    expect(select(c)!.value).toBe("a1");
    expect(c.querySelector('[data-canvas-settings-bar="walk"]')!.textContent).toContain("Alpha");
  });

  it("a choice sends ONE POST naming the canvas, the version read and ONE setting, and no cards; the 200 body redraws", async () => {
    h.post = { status: 200, data: servedState({ setting_version: 2, settings: [servedSetting({ value: "a2", value_label: "Alpha two" })] }) };
    const c = await mounted();
    fireEvent.change(select(c)!, { target: { value: "a2" } });
    await waitFor(() => expect(useCanvasStore.getState().canvasState.walk?.settingVersion).toBe(2));
    const posts = settingsCalls("post");
    expect(posts.map((p) => p.url)).toEqual([PATH]);
    const body = posts[0]!.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["canvas_id", "setting", "setting_version"]);
    expect(body).toEqual({ canvas_id: "walk", setting_version: 1, setting: { referent: REF_A, kind: "one", value: "a2" } });
    expect(select(c)!.value).toBe("a2");
    expect(settingsCalls("get")).toHaveLength(1);
    expect(c.querySelector("[data-canvas-error]")).toBeNull();
  });

  it("a 409 setting_version_stale redraws from its own body, with no second GET", async () => {
    const current = servedState({ setting_version: 5, settings: [servedSetting({ value: "a3", value_label: "Alpha three" })] });
    h.post = { status: 409, data: { detail: { error: "setting_version_stale", ...current } } };
    const c = await mounted();
    fireEvent.change(select(c)!, { target: { value: "a2" } });
    await waitFor(() => expect(useCanvasStore.getState().canvasState.walk?.settingVersion).toBe(5));
    expect(select(c)!.value).toBe("a3");
    expect(settingsCalls("get")).toHaveLength(1);
    expect(settingsCalls("post")).toHaveLength(1);
    expect(c.querySelector("[data-canvas-error]")).toBeNull();
  });

  it("a refusal shows the server's sentence and keeps the body", async () => {
    h.post = { status: 422, data: { detail: "That value is not yours to set." } };
    const c = await mounted();
    fireEvent.change(select(c)!, { target: { value: "a2" } });
    await waitFor(() => expect(c.querySelector("[data-canvas-error]")?.textContent).toBe("That value is not yours to set."));
    expect(useCanvasStore.getState().canvasState.walk?.settingVersion).toBe(1);
  });

  it("a change with no response at all shows an error", async () => {
    h.post = "network";
    const c = await mounted();
    fireEvent.change(select(c)!, { target: { value: "a2" } });
    await waitFor(() => expect(c.querySelector("[data-canvas-error]")?.textContent).toBe("Network Error"));
    expect(settingsCalls("post")).toHaveLength(1);
  });

  it("a refused read (today's producer: no such route) draws nothing and sends nothing else", async () => {
    h.get = { status: 404, data: { detail: "Not Found" } };
    const { container } = render(<GlobalCanvasStage />);
    await waitFor(() => expect(settingsCalls("get")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('[data-canvas-settings-bar="walk"]')).toBeNull();
    expect(settingsCalls("post")).toEqual([]);
  });
});

// rev-a's Q1 on #72: `walk` encodes to itself, so dropping encodeURIComponent turned nothing red. An id with a
// space and a slash must reach the wire encoded, on both calls; a raw slash would name a different route.
describe("the canvas id is encoded in the settings path", () => {
  const ID = "a b/c";
  const ENCODED = "/me/canvases/a%20b%2Fc/settings";

  it("GET encodes it", async () => {
    await readCanvasSettings(ID, new AbortController().signal);
    expect(settingsCalls("get").map((c) => c.url)).toEqual([ENCODED]);
  });

  it("POST encodes it, and the body still names the canvas raw", async () => {
    await changeCanvasSetting({ canvas_id: ID, setting_version: 1, setting: { referent: REF_A, kind: "one", value: "a2" } }, new AbortController().signal);
    const posts = settingsCalls("post");
    expect(posts.map((c) => c.url)).toEqual([ENCODED]);
    expect((posts[0]!.body as Record<string, unknown>).canvas_id).toBe(ID);
  });
});

/**
 * The stage mounts the canvas settings bar only for a stored canvas, with the flag on and a canvas
 * transport set; and a slot draws the newest canvas re-run of its chain. Composed fixtures.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { Artifact } from "@/api/types";

vi.mock("@/components/elicitation/AskedSection", () => ({ AskedSection: () => null }));
vi.mock("./AnswerBody", () => ({ AnswerBody: () => null }));
vi.mock("./CanvasPane", () => ({ CanvasPane: () => null }));
vi.mock("./DockBar", () => ({ DockBar: () => null }));
vi.mock("./PlanningChrome", () => ({ PlanningChrome: () => null }));
vi.mock("./CanvasExportButton", () => ({ CanvasExportButton: () => null }));
vi.mock("./StageCard", () => ({
  StageCard: ({ artifact, canvasId, canvasItemId }: { artifact: { id: string }; canvasId?: string; canvasItemId?: string }) => (
    <div data-stage-card={artifact.id} data-canvas-id={canvasId ?? ""} data-canvas-item-id={canvasItemId ?? ""} />
  ),
}));
vi.mock("@/api/client", async (orig) => ({
  ...(await orig<object>()),
  fetchLineageEdges: vi.fn().mockResolvedValue({ ok: true, edges: [] }),
  fetchCanvases: vi.fn().mockResolvedValue([]),
  saveCanvases: vi.fn().mockResolvedValue(undefined),
  fetchAnswerBody: vi.fn().mockResolvedValue(null),
}));

import { GlobalCanvasStage } from "./GlobalCanvasStage";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";
import { setCanvasTransport } from "@/lib/canvasTransport";
import { canvasCardKey } from "@/lib/canvasSettings";
import { readCanvasState } from "@/lib/canvasTransport";
import { servedState } from "@/lib/canvasSettings.fixtures";

const art = (id: string) =>
  ({ id, question_text: `question ${id}`, summary: "", routing: null, rendered_output: { archetype: "MULTI_SERIES", components: [{ archetype: "MULTI_SERIES", rows: [] }] } }) as unknown as Artifact;

function seed(view: string) {
  useCanvasStore.setState({
    artifacts: [art("c1"), art("c2"), art("n1")],
    currentArtifactId: null, canvasDrawn: {},
    canvasState: { walk: readCanvasState(servedState())! },
  });
  useStageStore.setState({
    canvases: [{ id: "walk", name: "walk", items: [{ id: "c1", x: 0, y: 0 }, { id: "c2", x: 400, y: 0 }] }],
    view,
  });
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 700 });
  vi.stubGlobal("ResizeObserver", class { cb: () => void; constructor(cb: () => void) { this.cb = cb; } observe() { this.cb(); } disconnect() {} unobserve() {} });
  setCanvasTransport({ read: async () => null, change: async () => ({ kind: "failed", message: "x" }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setCanvasTransport(null);
  localStorage.removeItem("cortex.canvasSettings");
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null, canvasDrawn: {}, canvasState: {} });
  useStageStore.setState({ focusId: null, fullPane: false, view: "global", groupKey: null, canvases: [] });
});

const bar = (c: Element) => c.querySelector("[data-canvas-settings-bar]");

describe("the bar's mount", () => {
  it("is mounted on a stored canvas with the flag on and a transport", () => {
    localStorage.setItem("cortex.canvasSettings", "1");
    seed("walk");
    const { container } = render(<GlobalCanvasStage />);
    expect(bar(container)).not.toBeNull();
    const card = container.querySelector('[data-stage-card="c1"]')!;
    expect(card.getAttribute("data-canvas-id")).toBe("walk");
    expect(card.getAttribute("data-canvas-item-id")).toBe("c1");
  });
  it("is not mounted with the flag off, and the card is told no canvas", () => {
    seed("walk");
    const { container } = render(<GlobalCanvasStage />);
    expect(bar(container)).toBeNull();
    const card = container.querySelector('[data-stage-card="c1"]')!;
    expect(card.getAttribute("data-canvas-id")).toBe("");
    expect(card.getAttribute("data-canvas-item-id")).toBe("");
  });
  it("is not mounted on GLOBAL", () => {
    localStorage.setItem("cortex.canvasSettings", "1");
    seed("global");
    expect(bar(render(<GlobalCanvasStage />).container)).toBeNull();
  });
  it("is not mounted with no transport", () => {
    localStorage.setItem("cortex.canvasSettings", "1");
    setCanvasTransport(null);
    seed("walk");
    expect(bar(render(<GlobalCanvasStage />).container)).toBeNull();
  });
});

describe("a slot draws the head the server served for it", () => {
  it("flag on: the served head once the body is loaded; a head recorded for another canvas is ignored", () => {
    localStorage.setItem("cortex.canvasSettings", "1");
    seed("walk");
    useCanvasStore.setState({ canvasDrawn: { [canvasCardKey("walk", "c1")]: "n1" } });
    const { container } = render(<GlobalCanvasStage />);
    expect(container.querySelector('[data-stage-card="n1"]')).not.toBeNull();
    expect(container.querySelector('[data-stage-card="c1"]')).toBeNull();
    cleanup();
    useCanvasStore.setState({ canvasDrawn: { [canvasCardKey("elsewhere", "c1")]: "n1" } });
    const again = render(<GlobalCanvasStage />).container;
    expect(again.querySelector('[data-stage-card="c1"]')).not.toBeNull();
    expect(again.querySelector('[data-stage-card="n1"]')).toBeNull();
  });
  it("flag on, body not loaded: the slot draws its own item", () => {
    localStorage.setItem("cortex.canvasSettings", "1");
    seed("walk");
    const { container } = render(<GlobalCanvasStage />);
    expect(container.querySelector('[data-stage-card="c1"]')).not.toBeNull();
  });
  it("flag off: the slot is unchanged", () => {
    seed("walk");
    useCanvasStore.setState({ canvasDrawn: { [canvasCardKey("walk", "c1")]: "n1" } });
    const { container } = render(<GlobalCanvasStage />);
    expect(container.querySelector('[data-stage-card="c1"]')).not.toBeNull();
    expect(container.querySelector('[data-stage-card="n1"]')).toBeNull();
  });
});

/**
 * The canvas bar's settings on a card, through the REAL chain: a raw served body composed from
 * `canvasSettings.fixtures.ts` -> `readCanvasState` -> the canvas store -> the real HowThisWasRead.
 * Cortex matches nothing: the served `landed_on` says which row the bar's value replaced. Invented names.
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import type { Artifact } from "@/api/types";
import type { RouteDecision } from "@/api/generated/bff";
import { HowThisWasRead } from "./HowThisWasRead";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";
import { readCanvasState, setCanvasTransport } from "@/lib/canvasTransport";
import { setRerunTransport } from "@/lib/rerunTransport";
import { controlsWith, REF_A, REF_B, servedCard, servedCase, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

const ROUTING = {
  about: { label: "Subject label", uri: "http://x/s#S", confidence: 0.9 },
  action: { label: "Action label", iri: "mesh:verb", confidence: 0.9, classify_called: true, candidate_count: 1 },
  handled_by: { engine_name: "e", provider: "e", endpoint_url: "http://e/x" },
} as unknown as RouteDecision;

const CARD = "i1-head";
const CANVAS = "canvas-1";
const controls = controlsWith({
  params: [
    { name: "alpha", referent: REF_A, label: "Alpha", options: [{ value: "a2", label: "Alpha two" }, { value: "a3", label: "Alpha three" }] },
    { name: "own1", label: "Own one", options: [{ value: "o1", label: "O1" }, { value: "o2", label: "O2" }] },
  ],
});

function seed(o: { cards?: Record<string, unknown>[]; settings?: Record<string, unknown>[]; withControls?: boolean; view?: string; answerControls?: boolean; canvasSettings?: boolean }) {
  window.localStorage.clear();
  if (o.answerControls !== false) window.localStorage.setItem("cortex.answerControls", "1");
  if (o.canvasSettings !== false) window.localStorage.setItem("cortex.canvasSettings", "1");
  const state = readCanvasState(servedState({ settings: o.settings ?? [servedSetting()], cards: o.cards ?? [servedCard()] }))!;
  const a = {
    id: CARD, status: "complete", question_text: "q", summary: "", routing: ROUTING, rendered_output: { components: [] },
    resolved_intent: { accepted_slots: { alpha: "a1" } }, created_at: 1, watermark: 0,
  } as unknown as Artifact;
  useCanvasStore.setState({
    artifacts: [a], currentArtifactId: CARD, rerun: {}, rerunOf: {},
    controls: o.withControls === false ? {} : { [CARD]: controls! },
    canvasState: { [CANVAS]: state }, canvasDrawn: {},
  });
  useStageStore.setState({ view: o.view ?? CANVAS });
  return render(<HowThisWasRead />).container;
}
const q = (c: ParentNode, s: string) => c.querySelector(s) as HTMLElement | null;
const qa = (c: ParentNode, s: string) => Array.from(c.querySelectorAll(s));

beforeEach(() => {
  setCanvasTransport({ read: async () => null, change: async () => ({ kind: "failed", message: "x" }) });
  setRerunTransport({ rerun: () => new Promise(() => {}), searchValues: async () => undefined } as never);
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setCanvasTransport(null);
  setRerunTransport(null);
  useStageStore.setState({ view: "global" });
});

describe("a card on a canvas with a set setting", () => {
  it("1. finished + applied, controls on: the bar's value is read-only, own controls wait behind the toggle", () => {
    const c = seed({});
    const row = q(c, '[data-from-canvas][data-slot="alpha"]')!;
    expect(row.textContent).toContain("Alpha one");
    expect(row.querySelector("select, input")).toBeNull();
    expect(q(c, 'select[data-control="alpha"]')).toBeNull();
    expect(q(c, 'select[data-control="own1"]')).toBeNull();
    fireEvent.click(q(c, "[data-canvas-own-toggle]")!);
    expect(q(c, 'select[data-control="own1"]')).not.toBeNull();
    expect(q(c, 'select[data-control="alpha"]')).toBeNull();
  });
  it("2. controls off: the held row is still drawn and the recorded row for that slot is not", () => {
    const c = seed({ answerControls: false });
    expect(qa(c, '[data-from-canvas][data-slot="alpha"]')).toHaveLength(1);
    expect(qa(c, '[data-slot="alpha"]')).toHaveLength(1);
    expect(c.textContent).not.toContain("No settings recorded");
    expect(q(c, "[data-canvas-own-toggle]")).toBeNull();
  });
  it("3. a filter case on a card with no served controls: a filter row", () => {
    const c = seed({ withControls: false, cards: [servedCard({ cases: [servedCase({ applied_as: "filter", landed_on: "dim1" })] })] });
    const row = q(c, '[data-from-canvas-as="filter"]')!;
    expect(row.getAttribute("data-slot")).toBe("dim1");
    expect(row.textContent).toContain("Alpha one");
  });
  it("4. running: no held row, own controls still hidden behind the toggle", () => {
    const c = seed({ cards: [servedCard({ pending: "p", outcome: undefined })] });
    expect(q(c, "[data-from-canvas]")).toBeNull();
    const t = q(c, "[data-canvas-own-toggle]")!;
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(q(c, 'select[data-control="own1"]')).toBeNull();
  });
  it("5. an unaffected case: the card says it does not use the setting", () => {
    // Controls off: the read-only path draws the line (with controls on it sits behind the toggle).
    const c = seed({
      answerControls: false,
      settings: [servedSetting(), servedSetting({ referent: REF_B, label: "Beta", value: "b1", value_label: "Beta one" })],
      cards: [servedCard({ cases: [servedCase(), servedCase({ referent: REF_B, applied_as: "unaffected", landed_on: null })] })],
    });
    expect(q(c, "[data-canvas-not-used]")!.textContent).toContain("Beta: not used by this card");
  });
  it("6. flag off: nothing of the canvas, own controls drawn", () => {
    const c = seed({ canvasSettings: false });
    expect(q(c, "[data-from-canvas]")).toBeNull();
    expect(q(c, "[data-canvas-own-toggle]")).toBeNull();
    expect(q(c, "[data-canvas-not-used]")).toBeNull();
    expect(q(c, 'select[data-control="own1"]')).not.toBeNull();
  });
  it("7. view global with the flag on: as off a canvas", () => {
    const c = seed({ view: "global" });
    expect(q(c, "[data-from-canvas]")).toBeNull();
    expect(q(c, "[data-canvas-own-toggle]")).toBeNull();
    expect(q(c, 'select[data-control="own1"]')).not.toBeNull();
  });
});

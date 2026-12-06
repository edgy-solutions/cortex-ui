/**
 * A card on a canvas with a served view (`canvasSettings` flag): a canvas-held param or dimension
 * filter is a read-only "from canvas" row with no control; the card's own settings sit behind
 * "Settings"; a card on no canvas is unchanged. Composed fixtures, invented names.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { SettingsControls } from "./SettingsControls";
import type { CanvasCardView } from "@/lib/canvasSettings";
import { controlsWith, REF_A } from "@/lib/canvasSettings.fixtures";

afterEach(cleanup);

const controls = controlsWith({
  params: [
    { name: "alpha", referent: REF_A, label: "Alpha", options: [{ value: "a2", label: "Alpha two" }, { value: "a3", label: "Alpha three" }] },
    { name: "own1", label: "Own one", options: [{ value: "o1", label: "O1" }, { value: "o2", label: "O2" }] },
  ],
  dimensions: [{ name: "dim1", referent: "urn:x:D", label: "Dim one", options: ["d1", "d2"] }],
});
const q = (c: Element, s: string) => c.querySelector(s) as HTMLElement | null;
const draw = (canvas?: CanvasCardView) =>
  render(<SettingsControls cardId="m1" controls={controls!} rows={[]} renderRow={() => null} canvas={canvas} />).container;
const parameterView: CanvasCardView = { fromCanvas: { alpha: { label: "Alpha", valueLabel: "Alpha three", as: "parameter" } }, notUsed: [] };
const filterView: CanvasCardView = { fromCanvas: { dim1: { label: "Dim one", valueLabel: "Dim one d2", as: "filter" } }, notUsed: [] };

describe("on a canvas", () => {
  it("holds a canvas param read-only, marked from canvas, with no control", () => {
    const c = draw(parameterView);
    const row = q(c, '[data-slot="alpha"]')!;
    expect(row.hasAttribute("data-from-canvas")).toBe(true);
    expect(row.getAttribute("data-from-canvas-as")).toBe("parameter");
    expect(row.textContent).toContain("Alpha three");
    expect(row.textContent).toContain("from canvas");
    expect(row.querySelector("select, input")).toBeNull();
  });
  it("holds a dimension filter read-only as a filter row", () => {
    const c = draw(filterView);
    const row = q(c, '[data-slot="dim1"]')!;
    expect(row.getAttribute("data-from-canvas-as")).toBe("filter");
    expect(row.textContent).toContain("Dim one d2");
    expect(row.querySelector("select, input")).toBeNull();
  });
  it("hides the card's own settings until Settings is opened", () => {
    const c = draw(parameterView);
    expect(q(c, '[data-slot="own1"]')).toBeNull();
    fireEvent.click(q(c, "[data-canvas-own-toggle]")!);
    expect(q(c, '[data-slot="own1"]')).not.toBeNull();
    expect(q(c, '[data-slot="alpha"] select')).toBeNull();
  });
  it("names a set setting the card does not use, inside Settings", () => {
    const c = draw({ fromCanvas: {}, notUsed: ["Alpha"] });
    expect(q(c, "[data-canvas-not-used]")).toBeNull();
    fireEvent.click(q(c, "[data-canvas-own-toggle]")!);
    expect(q(c, "[data-canvas-not-used]")!.textContent).toBe("Alpha: not used by this card");
  });
});

describe("off a canvas", () => {
  it("is the single-card panel: own controls drawn, no toggle, no from-canvas mark", () => {
    const c = draw(undefined);
    expect(q(c, '[data-slot="own1"] select')).not.toBeNull();
    expect(q(c, '[data-slot="alpha"] select')).not.toBeNull();
    expect(q(c, "[data-canvas-own-toggle]")).toBeNull();
    expect(q(c, "[data-from-canvas]")).toBeNull();
  });
});

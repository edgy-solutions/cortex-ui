/**
 * A card on a canvas with set settings (`canvasSettings` flag): the canvas-held param is a
 * read-only "from canvas" row with no control; the card's own settings sit behind "Settings"; a
 * card on no canvas is unchanged. Composed fixtures.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { SettingsControls } from "./SettingsControls";
import { readControls } from "@/lib/answerControls";
import { canvasCardView, deriveGlobals } from "@/lib/canvasSettings";
import { card, c1, c2, REF_A, REF_B } from "@/lib/canvasSettings.fixtures";

afterEach(cleanup);

const own = card("m1", [
  { name: "alpha", referent: REF_A, label: "Alpha", options: ["a2", "a3"], labels: { a2: "Alpha two", a3: "Alpha three" } },
  { name: "own1", label: "Own one", options: ["o1", "o2"] },
]);
const peer = c2();
const globals = deriveGlobals([own, peer].map((c) => ({ answerId: c.id, settings: (c.artifact.resolved_intent as { settings: unknown }).settings })));
const controlsById = { m1: readControls(own.controls), c2: readControls(peer.controls) };
const set = [{ referent: REF_A, kind: "one", value: "a3" }, { referent: REF_B, kind: "one", value: "a1" }];
const view = () => canvasCardView("m1", globals, set, controlsById);
const q = (c: Element, s: string) => c.querySelector(s) as HTMLElement | null;
const draw = (canvas?: ReturnType<typeof view>) =>
  render(<SettingsControls cardId="m1" controls={readControls(own.controls)!} rows={[]} renderRow={() => null} canvas={canvas} />).container;

describe("on a canvas", () => {
  it("holds the canvas value read-only, marked from canvas, with no control", () => {
    const c = draw(view());
    const row = q(c, '[data-slot="alpha"]')!;
    expect(row.hasAttribute("data-from-canvas")).toBe(true);
    expect(row.textContent).toContain("Alpha three");
    expect(row.textContent).toContain("from canvas");
    expect(row.querySelector("select, input")).toBeNull();
  });
  it("hides the card's own settings until Settings is opened", () => {
    const c = draw(view());
    expect(q(c, '[data-slot="own1"]')).toBeNull();
    fireEvent.click(q(c, "[data-canvas-own-toggle]")!);
    expect(q(c, '[data-slot="own1"]')).not.toBeNull();
    expect(q(c, '[data-slot="alpha"] select')).toBeNull();
  });
  it("names a set setting the card does not use, inside Settings", () => {
    const other = card("m3", [{ name: "x", referent: REF_B, options: ["a1"] }]);
    const gl = deriveGlobals([c1(), c2(), other].map((c) => ({ answerId: c.id, settings: (c.artifact.resolved_intent as { settings: unknown }).settings })));
    const v = canvasCardView("m3", gl, set, { m3: readControls(other.controls) });
    expect(v.notUsed).toEqual(["Alpha"]);
    const c = render(<SettingsControls cardId="m3" controls={readControls(other.controls)!} rows={[]} renderRow={() => null} canvas={v} />).container;
    expect(q(c, "[data-canvas-not-used]")).toBeNull();
    fireEvent.click(q(c, "[data-canvas-own-toggle]")!);
    expect(q(c, "[data-canvas-not-used]")!.textContent).toBe("Alpha: not used by this card");
  });
  it("an unset global leaves the card its own control", () => {
    const v = canvasCardView("m1", globals, [], controlsById);
    expect(v).toEqual({ fromCanvas: {}, notUsed: [] });
    // useCanvasCardView hands the panel nothing for an empty view, so the card is a single card.
    const c = draw(undefined);
    expect(q(c, '[data-slot="alpha"] select')).not.toBeNull();
  });
});

describe("off a canvas", () => {
  it("is the single-card panel: own controls drawn, no toggle, no from-canvas mark", () => {
    const c = draw(undefined);
    expect(q(c, '[data-slot="own1"] select')).not.toBeNull();
    expect(q(c, "[data-canvas-own-toggle]")).toBeNull();
    expect(q(c, "[data-from-canvas]")).toBeNull();
  });
});

/**
 * THE CANVAS FRAME REACHES A DRAWN CARD (`canvasSettings` flag).
 *
 * The frame's own tests render `CanvasCardFrame` directly, and the stage's tests mock `StageCard`
 * and read the `canvasId` it was handed. Neither sees the two hops between them: StageCard handing
 * `canvasId` to `AnswerBody`, and `AnswerBody` wrapping itself in the frame. A frame that every
 * test drives and no card mounts is the shape `askedPick.test` was written about. So: the hop is
 * driven through the real `AnswerBody`, and the mounts are asserted over the POPULATION of
 * `AnswerBody` elements in StageCard, with a floor so a walker that matches nothing cannot pass.
 *
 * The frame lives inside `AnswerBody`, not at the mount, because a wrapper at the mount comes
 * between the body and its `AskedSection` (see `askedPick.test`).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Artifact } from "@/api/types";

vi.mock("@/components/registry/SemanticInterpreter", () => ({
  SemanticInterpreter: () => <div data-interpreter>interpreter</div>,
}));
vi.mock("./AttemptFailed", () => ({ AttemptFailed: () => <span data-attempt-failed>failed card</span> }));

const { AnswerBody } = await import("./AnswerBody");
const { useCanvasStore } = await import("@/store/useCanvasStore");
const { setCanvasTransport } = await import("@/lib/canvasTransport");
const { readCanvasState } = await import("@/lib/canvasTransport");
const { noResultSentence } = await import("@/lib/canvasSettings");
const { __resetCanvasChangeForTests } = await import("@/lib/useCanvasChange");
const { servedCard, servedCase, servedSetting, servedState, REF_A, URI_A, URI_B } = await import("@/lib/canvasSettings.fixtures");

const CV = "canvas-under-test";
const ITEM = "item-under-test";
const ID = "answer-under-test";
const artifact = {
  id: ID, question_text: "an invented question", summary: "", routing: null,
  resolved_intent: { settings: { alpha: { referent: REF_A, kind: "one", value: "a0", value_label: "Alpha zero" } } },
} as unknown as Artifact;
const comps = [{ archetype: "INVENTED_WIDGET", data: {} }];
const status = () => document.querySelector("[data-canvas-card-status]")?.getAttribute("data-canvas-card-status") ?? null;
const interp = () => document.querySelector("[data-interpreter]");
const q = (s: string) => document.querySelector(s) as HTMLElement | null;
let calls: unknown[] = [];

beforeEach(() => {
  localStorage.setItem("cortex.canvasSettings", "1");
  useCanvasStore.setState({ canvasState: {}, canvasExpired: {}, canvasDrawn: {}, controls: {} });
  calls = [];
  setCanvasTransport({ read: async () => null, change: async (r) => { calls.push(r); return { kind: "failed", message: "x" }; } });
});
afterEach(() => {
  cleanup();
  __resetCanvasChangeForTests();
  setCanvasTransport(null);
  localStorage.removeItem("cortex.canvasSettings");
  useCanvasStore.setState({ canvasState: {}, canvasExpired: {}, canvasDrawn: {} });
});

/** The body the server serves for this canvas, with this slot's card entry. */
const put = (card: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  useCanvasStore.getState().setCanvasState(CV, readCanvasState(servedState({ settings: [servedSetting()], cards: [servedCard({ item_id: ITEM, head: ID, ...card })], ...extra }))!);
const draw = (props: { canvasId?: string; canvasItemId?: string } = { canvasId: CV, canvasItemId: ITEM }) =>
  render(<AnswerBody artifact={artifact} components={comps} {...props} />);

describe("AnswerBody wraps itself in the canvas frame, by the served phase", () => {
  it("running keeps the figures drawn, dimmed, inside the frame, and says what it is updating to", () => {
    put({ pending: "p1", outcome: undefined });
    draw();
    expect(status()).toBe("running");
    expect(interp()).not.toBeNull();
    expect(q("[data-canvas-card-status]")!.contains(interp())).toBe(true);
    expect(q("[data-canvas-updating]")!.textContent).toBe("updating to Alpha: Alpha one");
    expect(q("[data-canvas-card-status] .opacity-50")).not.toBeNull();
  });
  it("running with two cases shows one 'updating to' per case, in served order, each marked data-canvas-case", () => {
    put(
      { pending: "p1", outcome: undefined, cases: [servedCase({ referent: URI_A, landed_on: "alpha" }), servedCase({ referent: URI_B, applied_as: "filter", landed_on: "beta" })] },
      { settings: [servedSetting({ referent: URI_A }), servedSetting({ referent: URI_B, label: "Beta", value: "b1", value_label: "Beta one" })] },
    );
    draw();
    const els = [...document.querySelectorAll("[data-canvas-updating]")] as HTMLElement[];
    expect(els.map((e) => e.getAttribute("data-canvas-case"))).toEqual(["alpha", "beta"]);
    expect(els.map((e) => e.textContent)).toEqual(["updating to Alpha: Alpha one", "updating to Beta: Beta one"]);
  });
  it("running with two settings set and no case says just 'updating'", () => {
    put({ pending: "p1", outcome: undefined, cases: [] }, { settings: [servedSetting(), servedSetting({ referent: "urn:x:B", label: "Beta" })] });
    draw();
    expect(q("[data-canvas-updating]")!.textContent).toBe("updating");
  });
  it("value_refused does NOT mount the figures; it says so, with the reason", () => {
    put({ outcome: "value_refused", reason: "Not for this card." });
    draw();
    expect(status()).toBe("value_refused");
    expect(interp()).toBeNull();
    expect(q("[data-canvas-refusal]")!.textContent).toBe("Not for this card.");
    expect(q("[data-canvas-not-applied]")!.textContent).toBe("Alpha: Alpha one (not applied to this card)");
  });
  it("an unknown outcome reads as value_refused", () => {
    put({ outcome: "novel" });
    draw();
    expect(status()).toBe("value_refused");
    expect(interp()).toBeNull();
  });
  it("measure_refused keeps the figures dimmed with the value they were computed with, and the reason", () => {
    put({ outcome: "measure_refused", reason: "Cannot compute." });
    draw();
    expect(status()).toBe("measure_refused");
    expect(interp()).not.toBeNull();
    expect(q("[data-canvas-not-applied]")!.textContent).toContain("Alpha: computed with Alpha zero");
    expect(q("[data-canvas-reason]")!.textContent).toBe("Cannot compute.");
  });
  it("failed is the failure card with its reason and trace id, and no figures", () => {
    put({ outcome: "failed", reason: "It broke.", trace_id: "tr-9" });
    draw();
    expect(status()).toBe("failed");
    expect(interp()).toBeNull();
    expect(q("[data-attempt-failed]")).not.toBeNull();
    expect(q("[data-canvas-failed-reason]")!.textContent).toBe("It broke.");
    expect(q("[data-canvas-trace]")!.textContent).toBe("trace tr-9");
  });
  it("a pending answer whose wait ran out is the failure card with the no-result sentence", () => {
    put({ pending: "p-old", outcome: undefined, deadline_ms: 125000 });
    useCanvasStore.setState({ canvasExpired: { "p-old": true } });
    draw();
    expect(status()).toBe("failed");
    expect(q("[data-canvas-failed-reason]")!.textContent).toBe(noResultSentence(125000));
    expect(interp()).toBeNull();
  });
  it("not_applied shows the figures, 'not yet applied', and a Re-run that makes one change", async () => {
    put({ outcome: undefined }, { setting_version: 3 });
    draw();
    expect(status()).toBe("not_applied");
    expect(interp()).not.toBeNull();
    expect(q("[data-canvas-not-yet]")!.textContent).toBe("not yet applied");
    fireEvent.click(q("[data-canvas-rerun]")!);
    await Promise.resolve();
    expect(calls).toEqual([{ canvasId: CV, settingVersion: 3, setting: { referent: REF_A, kind: "one", value: "a1" } }]);
  });
  it("applied and unaffected draw the figures with no wrapper", () => {
    put({ outcome: "applied" });
    const a = draw();
    expect(status()).toBeNull();
    expect(a.container.firstElementChild).toBe(interp());
    cleanup();
    put({ outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null })] });
    const b = draw();
    expect(status()).toBeNull();
    expect(b.container.firstElementChild).toBe(interp());
  });
  it("with no canvasId or item, the same state draws nothing of the canvas", () => {
    put({ outcome: "value_refused" });
    draw({});
    expect(status()).toBeNull();
    cleanup();
    draw({ canvasId: CV });
    expect(status()).toBeNull();
    expect(interp()).not.toBeNull();
  });
  it("another canvas's state, or another item's card, is not this card's", () => {
    put({ outcome: "value_refused" });
    draw({ canvasId: "some-other-canvas", canvasItemId: ITEM });
    expect(status()).toBeNull();
    cleanup();
    draw({ canvasId: CV, canvasItemId: "another-item" });
    expect(status()).toBeNull();
    expect(interp()).not.toBeNull();
  });
  it("with the flag off the frame is not there at all", () => {
    localStorage.removeItem("cortex.canvasSettings");
    put({ outcome: "value_refused" });
    draw();
    expect(status()).toBeNull();
    expect(interp()).not.toBeNull();
  });
});

describe("every AnswerBody StageCard mounts hands it the canvas", () => {
  it("each AnswerBody element in StageCard carries canvasId={canvasId} and canvasItemId={canvasItemId}", async () => {
    const ts = (await import("typescript")).default;
    const file = path.join(__dirname, "StageCard.tsx");
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let bodies = 0;
    const missing: string[] = [];
    const missingItem: string[] = [];
    const visit = (node: import("typescript").Node) => {
      const opening = ts.isJsxSelfClosingElement(node) ? node : ts.isJsxElement(node) ? node.openingElement : null;
      if (opening && opening.tagName.getText(sf) === "AnswerBody") {
        bodies += 1;
        const attr = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "canvasId");
        const init = attr && ts.isJsxAttribute(attr) ? attr.initializer?.getText(sf) : undefined;
        if (init !== "{canvasId}") missing.push(`StageCard.tsx:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
        const itemAttr = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "canvasItemId");
        const itemInit = itemAttr && ts.isJsxAttribute(itemAttr) ? itemAttr.initializer?.getText(sf) : undefined;
        if (itemInit !== "{canvasItemId}") missingItem.push(`StageCard.tsx:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(sf, visit);
    // Positive control: StageCard draws a body on its panel branch AND its preview branch.
    expect(bodies, "the scan found fewer AnswerBody mounts than StageCard's two branches").toBeGreaterThanOrEqual(2);
    expect(missing, `AnswerBody with no canvasId: ${missing.join(", ")}`).toEqual([]);
    expect(missingItem, `AnswerBody with no canvasItemId: ${missingItem.join(", ")}`).toEqual([]);
  });
});

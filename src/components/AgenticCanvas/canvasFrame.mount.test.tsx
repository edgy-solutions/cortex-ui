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
import { render, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Artifact } from "@/api/types";

vi.mock("@/components/registry/SemanticInterpreter", () => ({
  SemanticInterpreter: () => <div data-interpreter>interpreter</div>,
}));
vi.mock("./AttemptFailed", () => ({ AttemptFailed: () => <span data-attempt-failed>failed card</span> }));

const { AnswerBody } = await import("./AnswerBody");
const { useCanvasStore } = await import("@/store/useCanvasStore");
const { canvasCardKey } = await import("@/lib/canvasSettings");

const CV = "canvas-under-test";
const ID = "answer-under-test";
const artifact = { id: ID, question_text: "an invented question", summary: "", routing: null } as unknown as Artifact;
const comps = [{ archetype: "INVENTED_WIDGET", data: {} }];
const status = () => document.querySelector("[data-canvas-card-status]")?.getAttribute("data-canvas-card-status") ?? null;
const interp = () => document.querySelector("[data-interpreter]");

beforeEach(() => {
  localStorage.setItem("cortex.canvasSettings", "1");
  useCanvasStore.setState({ canvasCard: {} });
});
afterEach(() => {
  cleanup();
  localStorage.removeItem("cortex.canvasSettings");
  useCanvasStore.setState({ canvasCard: {} });
});

const put = (st: Record<string, unknown>) =>
  useCanvasStore.getState().setCanvasCard(canvasCardKey(CV, ID), { version: 1, shown: [], ...st } as never);

describe("AnswerBody wraps itself in the canvas frame", () => {
  it("value_refused on this card's canvas hides the figures and says so", () => {
    put({ status: "value_refused", reason: "Not for this card." });
    render(<AnswerBody artifact={artifact} components={comps} canvasId={CV} />);
    expect(status()).toBe("value_refused");
    expect(interp()).toBeNull();
  });
  it("updating keeps the figures drawn, inside the frame", () => {
    put({ status: "updating" });
    render(<AnswerBody artifact={artifact} components={comps} canvasId={CV} />);
    expect(status()).toBe("updating");
    expect(interp()).not.toBeNull();
    expect(document.querySelector("[data-canvas-card-status]")!.contains(interp())).toBe(true);
  });
  it("with no canvasId the same state draws nothing of the canvas", () => {
    put({ status: "value_refused" });
    const { container } = render(<AnswerBody artifact={artifact} components={comps} />);
    expect(status()).toBeNull();
    expect(container.firstElementChild).toBe(interp());
  });
  it("another canvas's state is not this card's", () => {
    put({ status: "value_refused" });
    render(<AnswerBody artifact={artifact} components={comps} canvasId="some-other-canvas" />);
    expect(status()).toBeNull();
    expect(interp()).not.toBeNull();
  });
});

describe("every AnswerBody StageCard mounts hands it the canvas", () => {
  it("each AnswerBody element in StageCard carries canvasId={canvasId}", async () => {
    const ts = (await import("typescript")).default;
    const file = path.join(__dirname, "StageCard.tsx");
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let bodies = 0;
    const missing: string[] = [];
    const visit = (node: import("typescript").Node) => {
      const opening = ts.isJsxSelfClosingElement(node) ? node : ts.isJsxElement(node) ? node.openingElement : null;
      if (opening && opening.tagName.getText(sf) === "AnswerBody") {
        bodies += 1;
        const attr = opening.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "canvasId");
        const init = attr && ts.isJsxAttribute(attr) ? attr.initializer?.getText(sf) : undefined;
        if (init !== "{canvasId}") missing.push(`StageCard.tsx:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(sf, visit);
    // Positive control: StageCard draws a body on its panel branch AND its preview branch.
    expect(bodies, "the scan found fewer AnswerBody mounts than StageCard's two branches").toBeGreaterThanOrEqual(2);
    expect(missing, `AnswerBody with no canvasId: ${missing.join(", ")}`).toEqual([]);
  });
});

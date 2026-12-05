/**
 * The canvas settings bar and the card frame under it (`canvasSettings` flag), with a fake
 * transport. Fixtures are COMPOSED (`src/lib/canvasSettings.fixtures.ts`); expectations are
 * literals or read from them, never from the code under test.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import type { Artifact } from "@/api/types";

vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), fetchAnswerBody: vi.fn().mockResolvedValue(null) }));
vi.mock("./AttemptFailed", () => ({ AttemptFailed: () => <span data-attempt-failed>failed card</span> }));

import { CanvasSettingsBar } from "./CanvasSettingsBar";
import { CanvasCardFrame } from "./CanvasCardFrame";
import { useCanvasStore } from "@/store/useCanvasStore";
import { readControls } from "@/lib/answerControls";
import { canvasCardKey } from "@/lib/canvasSettings";
import { setCanvasTransport, type CanvasAdmission, type CanvasChangeRequest } from "@/lib/canvasTransport";
import { __resetCanvasChangeForTests } from "@/lib/useCanvasChange";
import { c1, c2, c6, cSearch, REF_A } from "@/lib/canvasSettings.fixtures";

const st = () => useCanvasStore.getState();
let n = 0;
let cv = "";
let calls: CanvasChangeRequest[] = [];
let admission: CanvasAdmission;
let held: { settings: { referent: string; kind: string; value: string }[]; settingVersion: number } | null = null;

const flush = () => act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); });
const q = (c: Element | Document, sel: string) => c.querySelector(sel) as HTMLElement | null;

function seed(cs: ReturnType<typeof c1>[]) {
  useCanvasStore.setState({
    artifacts: cs.map((c) => c.artifact as unknown as Artifact),
    controls: Object.fromEntries(cs.map((c) => [c.id, readControls(c.controls)!])),
    bodies: Object.fromEntries(cs.map((c) => [c.id, "loaded" as const])),
    canvasSettings: {}, canvasCard: {}, canvasRun: {}, canvasCards: {}, canvasIdOf: {}, rerunOf: {},
  });
}

const cardsOf = (cs: ReturnType<typeof c1>[]) => cs.map((c) => ({ id: c.id, question: (c.artifact as { question_text: string }).question_text, slot: c.id as string | null }));

function Harness({ cs, items }: { cs: ReturnType<typeof c1>[]; items: string[] }) {
  return (
    <div>
      <CanvasSettingsBar canvasId={cv} cards={cardsOf(cs)} itemIds={items} />
      {cs.map((c) => (
        <div key={c.id} data-card={c.id}>
          <CanvasCardFrame canvasId={cv} artifact={c.artifact as unknown as Artifact}>
            <span data-figures={c.id}>figures {c.id}</span>
          </CanvasCardFrame>
        </div>
      ))}
    </div>
  );
}

beforeEach(() => {
  localStorage.setItem("cortex.canvasSettings", "1");
  cv = `bar-${++n}`;
  calls = [];
  held = null;
  admission = { kind: "admitted", settingVersion: 1, entries: ["c1", "c2", "c6"].map((id) => ({ answerId: id, admitted: true, newAnswerId: `new-${id}`, deadlineMs: 60000, traceId: `t-${id}` })) };
  setCanvasTransport({
    read: async () => held,
    change: async (req) => { calls.push(req); return admission; },
    onResult: () => () => {},
  });
});
afterEach(() => {
  cleanup();
  __resetCanvasChangeForTests();
  setCanvasTransport(null);
  localStorage.removeItem("cortex.canvasSettings");
});

describe("what the bar draws", () => {
  it("draws nothing while no setting is global", () => {
    seed([c1()]);
    const { container } = render(<Harness cs={[c1()]} items={["c1"]} />);
    expect(q(container, "[data-canvas-settings-bar]")).toBeNull();
  });
  it("offers the shared values, labelled, with 'varies' while unset", async () => {
    seed([c1(), c2(), c6()]);
    const { container } = render(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2", "c6"]} />);
    await flush();
    const sel = q(container, `[data-canvas-control]`) as HTMLSelectElement;
    // The attribute names the setting by value, printable, so a selector can address one setting.
    const key = JSON.stringify([REF_A, "one"]);
    expect(sel.getAttribute("data-canvas-control")).toBe(key);
    expect(container.querySelector(`[data-canvas-control='${key}']`)).toBe(sel);
    expect([...sel.options].map((o) => [o.value, o.textContent])).toEqual([["", "varies"], ["a2", "Alpha two"], ["a3", "Alpha three"]]);
    expect(sel.value).toBe("");
  });
  it("shows the set value read from the server", async () => {
    held = { settings: [{ referent: REF_A, kind: "one", value: "a3" }], settingVersion: 4 };
    seed([c1(), c2(), c6()]);
    const { container } = render(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2", "c6"]} />);
    await flush();
    expect((q(container, `[data-canvas-control]`) as HTMLSelectElement).value).toBe("a3");
  });
  it("says why a setting is not offered when a card draws it as a search", async () => {
    seed([c1(), cSearch()]);
    const { container } = render(<Harness cs={[c1(), cSearch()]} items={["c1", "c7"]} />);
    await flush();
    expect(q(container, `[data-canvas-control]`)).toBeNull();
    expect(q(container, "[data-canvas-not-offered]")!.textContent).toBe("not offered: a card draws this as a search or text");
  });
});

describe("a change", () => {
  it("is one request for every card, and each card says it is updating", async () => {
    seed([c1(), c2(), c6()]);
    const { container } = render(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2", "c6"]} />);
    await flush();
    fireEvent.change(q(container, `[data-canvas-control]`)!, { target: { value: "a3" } });
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.answerIds).toEqual(["c1", "c2", "c6"]);
    expect(calls[0]!.settings).toEqual([{ referent: REF_A, kind: "one", value: "a3" }]);
    for (const id of ["c1", "c2", "c6"]) {
      expect(q(q(container, `[data-card="${id}"]`)!, "[data-canvas-updating]")!.textContent).toBe("updating to Alpha three");
      expect(q(container, `[data-figures="${id}"]`)).not.toBeNull();
    }
    expect(q(container, "[data-canvas-progress]")!.textContent).toBe("0 of 3 updated");
  });
  it("counts applied as results land and names the cards that did not take it", async () => {
    seed([c1(), c2(), c6()]);
    admission = { kind: "admitted", settingVersion: 1, entries: [
      { answerId: "c1", admitted: true, newAnswerId: "new-c1", deadlineMs: 60000 },
      { answerId: "c2", admitted: false, outcome: "value_refused", reason: "Not for this card." },
      { answerId: "c6", admitted: true, newAnswerId: "new-c6", deadlineMs: 60000 },
    ] };
    const { container } = render(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2", "c6"]} />);
    await flush();
    fireEvent.change(q(container, `[data-canvas-control]`)!, { target: { value: "a2" } });
    await flush();
    expect(q(container, "[data-canvas-progress]")!.textContent).toBe("1 of 3 updated");
    act(() => { st().landCanvasCard(cv, 1, "c1", "applied"); st().landCanvasCard(cv, 1, "c6", "applied"); });
    expect(q(container, "[data-canvas-progress]")!.textContent).toBe("applied to 2 of 3 (not applied: question c2)");
  });
  it("a refused request shows its reason", async () => {
    seed([c1(), c2(), c6()]);
    admission = { kind: "refused", status: 422, reason: "Refused whole." };
    const { container } = render(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2", "c6"]} />);
    await flush();
    fireEvent.change(q(container, `[data-canvas-control]`)!, { target: { value: "a2" } });
    await flush();
    expect(q(container, "[data-canvas-error]")!.textContent).toBe("Refused whole.");
  });
});

describe("a card joining a canvas with set settings", () => {
  it("fires one request with the whole set and every card; the first cards are not joiners", async () => {
    held = { settings: [{ referent: REF_A, kind: "one", value: "a2" }], settingVersion: 2 };
    seed([c1(), c2(), c6()]);
    const { container, rerender } = render(<Harness cs={[c1(), c2()]} items={["c1", "c2"]} />);
    await flush();
    expect(calls).toHaveLength(0);
    rerender(<Harness cs={[c1(), c2(), c6()]} items={["c1", "c2"]} />);
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.answerIds).toEqual(["c1", "c2", "c6"]);
    expect(calls[0]!.settings).toEqual([{ referent: REF_A, kind: "one", value: "a2" }]);
    expect(q(container, "[data-canvas-settings-bar]")).not.toBeNull();
  });
});

describe("the card frame by outcome", () => {
  const put = (status: "updating" | "value_refused" | "measure_refused" | "failed" | "readonly", extra: object = {}) =>
    act(() => st().setCanvasCard(canvasCardKey(cv, "c1"), { version: 1, status, shown: [{ label: "Alpha", valueLabel: "Alpha three", computedWith: "Label a1" }], ...extra }));
  const frame = () => render(<Harness cs={[c1(), c2()]} items={["c1", "c2"]} />).container;

  it("value_refused hides the figures and says the value was not applied to this card", () => {
    seed([c1(), c2()]);
    const c = frame();
    put("value_refused", { reason: "No such value for this card." });
    const f = q(c, '[data-card="c1"]')!;
    expect(q(f, "[data-figures]")).toBeNull();
    expect(q(f, "[data-canvas-refusal]")!.textContent).toBe("No such value for this card.");
    expect(q(f, "[data-canvas-not-applied]")!.textContent).toBe("Alpha: Alpha three (not applied to this card)");
  });
  it("measure_refused keeps the figures dimmed with the value they were computed with and the reason", () => {
    seed([c1(), c2()]);
    const c = frame();
    put("measure_refused", { reason: "The measure moved on." });
    const f = q(c, '[data-card="c1"]')!;
    expect(q(f, "[data-figures]")).not.toBeNull();
    expect(q(f, "[data-figures]")!.parentElement!.className).toContain("opacity-50");
    expect(q(f, "[data-canvas-not-applied]")!.textContent).toBe("not appliedAlpha: computed with Label a1The measure moved on.");
  });
  it("failed is the failure card with its trace id and no figures", () => {
    seed([c1(), c2()]);
    const c = frame();
    put("failed", { reason: "It broke.", traceId: "trace-9" });
    const f = q(c, '[data-card="c1"]')!;
    expect(q(f, "[data-figures]")).toBeNull();
    expect(q(f, "[data-attempt-failed]")).not.toBeNull();
    expect(q(f, "[data-canvas-trace]")!.textContent).toBe("trace trace-9");
    expect(q(f, "[data-canvas-updating]")).toBeNull();
  });
  it("another card's state touches nothing here", () => {
    seed([c1(), c2()]);
    const c = frame();
    put("value_refused");
    expect(q(q(c, '[data-card="c2"]')!, "[data-figures]")).not.toBeNull();
    expect(q(q(c, '[data-card="c2"]')!, "[data-canvas-card-status]")).toBeNull();
  });
  it("with the flag off the frame is not there at all", () => {
    localStorage.removeItem("cortex.canvasSettings");
    seed([c1(), c2()]);
    const c = frame();
    put("value_refused");
    expect(q(c, "[data-canvas-card-status]")).toBeNull();
    expect(q(q(c, '[data-card="c1"]')!, "[data-figures]")).not.toBeNull();
  });
});

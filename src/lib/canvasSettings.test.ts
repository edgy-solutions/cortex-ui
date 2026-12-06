/** The pure canvas-settings rules. Expectations are literals; fixtures are COMPOSED (`canvasSettings.fixtures.ts`). */
import { describe, it, expect } from "vitest";
import {
  cardPhase, canvasCardView, canvasProgress, caseSetting, classOf, formatLimit, noResultSentence, normalizeOutcome,
  notOfferedSentence, NOT_OFFERED_GENERIC, NOT_OFFERED_SENTENCE, setSettings, shownValue,
} from "@/lib/canvasSettings";
import { readCanvasState, type ServedCard, type ServedSetting } from "@/lib/canvasTransport";
import { controlsWith, REF_A, REF_B, servedCard, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

const card = (p: Record<string, unknown> = {}): ServedCard => readCanvasState(servedState({ cards: [servedCard(p)] }))!.cards[0]!;
const setting = (p: Record<string, unknown> = {}): ServedSetting => readCanvasState(servedState({ settings: [servedSetting(p)] }))!.settings[0]!;

/** The page's `refers_to` terms: only the two class shapes name a class (the deriveGlobals arms went with the matcher). */
describe("deriveGlobals matches by class", () => {
  it("classOf: the two shapes that name a class, and nothing else", () => {
    expect(classOf(REF_A)).toBe(REF_A);
    expect(classOf({ class: REF_B })).toBe(REF_B);
    expect(classOf("http://invented.example/ns#Thing")).toBe("http://invented.example/ns#Thing");
    for (const r of ["attribute", "value", undefined, "", "Thing", { class: "value" }]) expect(classOf(r), String(r)).toBeNull();
  });
});


describe("outcomes and wait sentences", () => {
  it("an unknown or missing outcome is value_refused", () => {
    expect(normalizeOutcome("novel")).toBe("value_refused");
    expect(normalizeOutcome(undefined)).toBe("value_refused");
    expect(normalizeOutcome(7)).toBe("value_refused");
    for (const o of ["applied", "measure_refused", "failed"]) expect(normalizeOutcome(o)).toBe(o);
  });
  it("names the server's limit, or says it named none", () => {
    expect(formatLimit(125000)).toBe("2:05");
    expect(noResultSentence(125000)).toBe("No result arrived before the server's limit (2:05).");
    expect(noResultSentence(null)).toBe("cortex stopped waiting after 10:00; the server named no limit.");
  });
});

describe("cardPhase (17.8.1 item 7)", () => {
  it("pending is running", () => expect(cardPhase(card({ pending: "p", outcome: undefined }))).toBe("running"));
  it("an outcome is finished", () => expect(cardPhase(card({ outcome: "applied" }))).toBe("finished"));
  it("no outcome on a parameter or filter card is not_applied", () => {
    expect(cardPhase(card({ outcome: undefined, applied_as: "parameter" }))).toBe("not_applied");
    expect(cardPhase(card({ outcome: undefined, applied_as: "filter" }))).toBe("not_applied");
  });
  it("no outcome on an unaffected card is unaffected", () => expect(cardPhase(card({ outcome: undefined, applied_as: "unaffected" }))).toBe("unaffected"));
  it("pending wins over an outcome", () => expect(cardPhase(card({ pending: "p", outcome: "applied" }))).toBe("running"));
  it("an outcome with applied_as unaffected is still finished", () => expect(cardPhase(card({ outcome: "applied", applied_as: "unaffected" }))).toBe("finished"));
  it("no outcome and an unknown applied_as is unaffected", () => expect(cardPhase(card({ outcome: undefined, applied_as: "dimension" }))).toBe("unaffected"));
});

describe("notOfferedSentence", () => {
  it("three codes give three distinct sentences, equal to the table", () => {
    const got = (["options_not_read", "search", "no_shared_value"] as const).map((c) => notOfferedSentence(c));
    expect(new Set(got).size).toBe(3);
    expect(got).toEqual([NOT_OFFERED_SENTENCE.options_not_read, NOT_OFFERED_SENTENCE.search, NOT_OFFERED_SENTENCE.no_shared_value]);
    expect(got[1]).toBe("not offered: a card draws this as a search");
  });
  it("an unknown, missing or prototype-named code is the generic sentence", () => {
    for (const c of ["novel", undefined, "", "toString", "__proto__", "constructor", "hasOwnProperty"]) expect(notOfferedSentence(c), String(c)).toBe(NOT_OFFERED_GENERIC);
  });
});

describe("caseSetting (display only)", () => {
  const A = setting({ referent: REF_A, kind: "one", label: "Alpha", value: "a1" });
  const B = setting({ referent: REF_B, kind: "one", label: "Beta", value: "b1", value_label: "Beta one" });
  const unsetA2 = setting({ referent: REF_A, kind: "many", value: null, value_label: null });
  const ctl = controlsWith({
    params: [{ name: "alpha", referent: REF_A, kind: "one" }, { name: "kk", referent: REF_B, kind: "one" }],
    dimensions: [{ dimension: "dim", refers_to: { class: REF_B }, uses: [] }],
  });

  it("parameter: found by the param's class and kind", () => {
    expect(caseSetting(card({ applied_as: "parameter", landed_on: "alpha" }), [B, A], ctl)).toBe(A);
    expect(caseSetting(card({ applied_as: "parameter", landed_on: "kk" }), [A, B], ctl)).toBe(B);
  });
  it("parameter: same class but another kind falls to the single-set fallback, or null with two set", () => {
    const ctlMany = controlsWith({ params: [{ name: "alpha", referent: REF_A, kind: "many" }] });
    expect(caseSetting(card({ landed_on: "alpha" }), [A], ctlMany)).toBe(A);
    expect(caseSetting(card({ landed_on: "alpha" }), [A, B], ctlMany)).toBeNull();
  });
  it("filter: found by the dimension's refers_to class", () => {
    expect(caseSetting(card({ applied_as: "filter", landed_on: "dim" }), [A, B], ctl)).toBe(B);
  });
  it("unset settings are ignored", () => {
    expect(setSettings([A, unsetA2, B])).toEqual([A, B]);
    expect(caseSetting(card({ landed_on: "zzz" }), [unsetA2, B], ctl)).toBe(B);
    expect(caseSetting(card({ landed_on: "alpha" }), [unsetA2], ctl)).toBeNull();
  });
  it("two set and no controls is null; one set and no controls is that one", () => {
    expect(caseSetting(card(), [A, B], undefined)).toBeNull();
    expect(caseSetting(card(), [A], undefined)).toBe(A);
    expect(caseSetting(card(), [A, unsetA2], undefined)).toBe(A);
  });
  it("shownValue: the label, else the value, else empty", () => {
    expect(shownValue(B)).toBe("Beta one");
    expect(shownValue(setting({ value_label: "" }))).toBe("a1");
    expect(shownValue(unsetA2)).toBe("");
  });
});

describe("canvasProgress", () => {
  const cards = readCanvasState(
    servedState({
      cards: [
        servedCard({ item_id: "run", pending: "p1", outcome: undefined }),
        servedCard({ item_id: "exp", pending: "p2", outcome: undefined }),
        servedCard({ item_id: "ok", outcome: "applied" }),
        servedCard({ item_id: "vr", outcome: "value_refused" }),
        servedCard({ item_id: "ny", outcome: undefined }),
        servedCard({ item_id: "un", outcome: undefined, applied_as: "unaffected" }),
        servedCard({ item_id: "unf", outcome: "applied", applied_as: "unaffected" }),
      ],
    }),
  )!.cards;
  it("counts the affected cards only, with expired ones settled and not applied", () => {
    expect(canvasProgress(cards, { p2: true })).toEqual({ of: 5, running: 1, settled: 3, applied: 1, notApplied: ["exp", "vr"], notYet: 1 });
  });
  it("with nothing expired the pending one is still running", () => {
    expect(canvasProgress(cards, {})).toEqual({ of: 5, running: 2, settled: 2, applied: 1, notApplied: ["vr"], notYet: 1 });
  });
  it("an empty list is all zero", () => {
    expect(canvasProgress([], {})).toEqual({ of: 0, running: 0, settled: 0, applied: 0, notApplied: [], notYet: 0 });
  });
});

describe("canvasCardView", () => {
  const A = setting({ referent: REF_A, kind: "one", label: "Alpha", value: "a2", value_label: "Alpha two" });
  const B = setting({ referent: REF_B, kind: "one", label: "Beta", value: "b1", value_label: "Beta one" });
  const ctl = controlsWith({ params: [{ name: "alpha", referent: REF_A, kind: "one" }], dimensions: [{ dimension: "dim", refers_to: REF_B, uses: [] }] });

  it("fromCanvas for a finished, applied parameter card", () => {
    expect(canvasCardView(card({ landed_on: "alpha" }), [A, B], ctl)).toEqual({ fromCanvas: { alpha: { label: "Alpha", valueLabel: "Alpha two", as: "parameter" } }, notUsed: [] });
  });
  it("fromCanvas for a finished, applied filter card", () => {
    expect(canvasCardView(card({ applied_as: "filter", landed_on: "dim" }), [A, B], ctl)).toEqual({ fromCanvas: { dim: { label: "Beta", valueLabel: "Beta one", as: "filter" } }, notUsed: [] });
  });
  it("not for running, not_applied or value_refused", () => {
    expect(canvasCardView(card({ pending: "p", outcome: undefined }), [A], ctl)).toBeUndefined();
    expect(canvasCardView(card({ outcome: undefined }), [A], ctl)).toBeUndefined();
    expect(canvasCardView(card({ outcome: "value_refused" }), [A], ctl)).toBeUndefined();
    expect(canvasCardView(card({ outcome: "measure_refused" }), [A], ctl)).toBeUndefined();
  });
  it("not when the case does not resolve or landed_on is missing", () => {
    expect(canvasCardView(card({ landed_on: "alpha" }), [A, B], undefined)).toBeUndefined();
    expect(canvasCardView(card({ landed_on: "" }), [A], ctl)).toBeUndefined();
  });
  it("notUsed: an unaffected card with exactly one set setting", () => {
    expect(canvasCardView(card({ outcome: undefined, applied_as: "unaffected" }), [A], ctl)).toEqual({ fromCanvas: {}, notUsed: ["Alpha"] });
    expect(canvasCardView(card({ outcome: undefined, applied_as: "unaffected" }), [setting({ label: "", value: "a1" })], ctl)!.notUsed).toEqual([REF_A]);
  });
  it("notUsed: not with two set, and not when the only one is unset", () => {
    expect(canvasCardView(card({ outcome: undefined, applied_as: "unaffected" }), [A, B], ctl)).toBeUndefined();
    expect(canvasCardView(card({ outcome: undefined, applied_as: "unaffected" }), [setting({ value: null })], ctl)).toBeUndefined();
  });
});

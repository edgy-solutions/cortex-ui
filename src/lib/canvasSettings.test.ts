/** The pure canvas-settings rules. Expectations are literals; fixtures are COMPOSED (`canvasSettings.fixtures.ts`). */
import { describe, it, expect } from "vitest";
import {
  cardPhase, canvasCardView, canvasProgress, classOf, formatLimit, noResultSentence, normalizeOutcome,
  notOfferedSentence, NOT_OFFERED_GENERIC, NOT_OFFERED_SENTENCE, setSettings, settingOfCase, shownValue,
} from "@/lib/canvasSettings";
import { readCanvasState, type ServedCard, type ServedSetting } from "@/lib/canvasTransport";
import { REF_A, REF_B, URI_A, URI_B, servedCard, servedCase, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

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
  it("no outcome on a card with a parameter or filter case is not_applied", () => {
    expect(cardPhase(card({ outcome: undefined, cases: [servedCase({ applied_as: "parameter" })] }))).toBe("not_applied");
    expect(cardPhase(card({ outcome: undefined, cases: [servedCase({ applied_as: "filter" })] }))).toBe("not_applied");
    expect(cardPhase(card({ outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null }), servedCase({ referent: REF_B, applied_as: "filter", landed_on: "d" })] }))).toBe("not_applied");
  });
  it("no outcome on a card whose cases are all unaffected, or with no cases, is unaffected", () => {
    expect(cardPhase(card({ outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null })] }))).toBe("unaffected");
    expect(cardPhase(card({ outcome: undefined, cases: [] }))).toBe("unaffected");
  });
  it("pending wins over an outcome", () => expect(cardPhase(card({ pending: "p", outcome: "applied" }))).toBe("running"));
  it("an outcome with only unaffected cases is still finished", () => expect(cardPhase(card({ outcome: "applied", cases: [servedCase({ applied_as: "unaffected", landed_on: null })] }))).toBe("finished"));
  it("no outcome and an unknown applied_as in a case is unaffected", () => expect(cardPhase(card({ outcome: undefined, cases: [servedCase({ applied_as: "dimension" })] }))).toBe("unaffected"));
  it("a per-card applied_as/landed_on with NO cases is ignored: unaffected", () => {
    expect(cardPhase(card({ outcome: undefined, cases: undefined, applied_as: "parameter", landed_on: "alpha" }))).toBe("unaffected");
  });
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

describe("settingOfCase (display only)", () => {
  const A = setting({ referent: REF_A, kind: "one", label: "Alpha", value: "a1" });
  const B = setting({ referent: REF_B, kind: "one", label: "Beta", value: "b1", value_label: "Beta one" });
  const unsetA2 = setting({ referent: REF_A, kind: "many", value: null, value_label: null });
  const cs = (p: Record<string, unknown> = {}) => card({ cases: [servedCase(p)] }).cases[0]!;

  it("the set setting with the same referent AND kind", () => {
    expect(settingOfCase(cs({ referent: REF_A, kind: "one" }), [B, A])).toBe(A);
    expect(settingOfCase(cs({ referent: REF_B, kind: "one" }), [A, B])).toBe(B);
  });
  it("same referent, another kind: null", () => expect(settingOfCase(cs({ referent: REF_A, kind: "many" }), [A, B])).toBeNull());
  it("no such referent: null", () => expect(settingOfCase(cs({ referent: "urn:x:none" }), [A, B])).toBeNull());
  it("unset settings are ignored", () => {
    expect(setSettings([A, unsetA2, B])).toEqual([A, B]);
    expect(settingOfCase(cs({ referent: REF_A, kind: "many" }), [unsetA2, B])).toBeNull();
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
        servedCard({ item_id: "un", outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: null })] }),
        servedCard({ item_id: "unf", outcome: "applied", cases: [servedCase({ applied_as: "unaffected", landed_on: null })] }),
        servedCard({ item_id: "nocases", outcome: undefined, cases: [] }),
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
  const A = setting({ referent: URI_A, kind: "one", label: "Alpha", value: "a2", value_label: "Alpha two" });
  const B = setting({ referent: URI_B, kind: "one", label: "Beta", value: "b1", value_label: "Beta one" });
  const caseA = (p: Record<string, unknown> = {}) => servedCase({ referent: URI_A, kind: "one", applied_as: "parameter", landed_on: "alpha", ...p });
  const caseB = (p: Record<string, unknown> = {}) => servedCase({ referent: URI_B, kind: "one", applied_as: "unaffected", landed_on: null, ...p });
  const view = (p: Record<string, unknown>, settings: ServedSetting[] = [A, B]) => canvasCardView(card(p), settings);

  it("fromCanvas for a finished, applied parameter case", () => {
    expect(view({ cases: [caseA()] }, [A])).toEqual({ fromCanvas: { alpha: { label: "Alpha", valueLabel: "Alpha two", as: "parameter" } }, notUsed: [] });
  });
  it("fromCanvas for a finished, applied filter case", () => {
    expect(view({ cases: [caseB({ applied_as: "filter", landed_on: "dim" })] })).toEqual({ fromCanvas: { dim: { label: "Beta", valueLabel: "Beta one", as: "filter" } }, notUsed: [] });
  });
  it("two set settings: A parameter, B unaffected, applied: exactly A's key, notUsed exactly [B's label]", () => {
    const v = view({ cases: [caseA(), caseB()] })!;
    expect(v.fromCanvas).toEqual({ alpha: { label: "Alpha", valueLabel: "Alpha two", as: "parameter" } });
    expect(v.notUsed).toEqual(["Beta"]);
  });
  it("the same card running: fromCanvas empty, notUsed still [B]", () => {
    expect(view({ pending: "p", outcome: undefined, cases: [caseA(), caseB()] })).toEqual({ fromCanvas: {}, notUsed: ["Beta"] });
  });
  it("not_applied and measure_refused: fromCanvas empty, notUsed kept", () => {
    expect(view({ outcome: undefined, cases: [caseA(), caseB()] })).toEqual({ fromCanvas: {}, notUsed: ["Beta"] });
    expect(view({ outcome: "measure_refused", cases: [caseA(), caseB()] })).toEqual({ fromCanvas: {}, notUsed: ["Beta"] });
  });
  it("value_refused with a parameter case: fromCanvas empty", () => {
    // A case still names a set setting, so the card is on a canvas: a view with empty rows (its own controls stay hidden).
    expect(view({ outcome: "value_refused", cases: [caseA()] })).toEqual({ fromCanvas: {}, notUsed: [] });
    expect(view({ outcome: "value_refused", cases: [caseA(), caseB()] })!.fromCanvas).toEqual({});
  });
  it("a case matching no set setting gives no entry either way", () => {
    expect(view({ cases: [caseA({ referent: "https://example.test/ont#Gamma" }), caseB({ referent: "https://example.test/ont#Delta" })] })).toBeUndefined();
    expect(view({ cases: [caseA()] }, [setting({ referent: URI_A, kind: "one", value: null, value_label: null })])).toBeUndefined();
    expect(view({ cases: [caseB()] }, [setting({ referent: URI_B, kind: "one", value: null, value_label: null })])).toBeUndefined();
  });
  it("a kind mismatch with the same referent gives no entry", () => {
    expect(view({ cases: [caseA({ kind: "many" }), caseB({ kind: "many" })] })).toBeUndefined();
  });
  it("landed_on missing: no fromCanvas row", () => {
    // The case names set A, so the card is on a canvas with nothing to show: empty rows, not undefined.
    expect(view({ cases: [caseA({ landed_on: "" })] }, [A])).toEqual({ fromCanvas: {}, notUsed: [] });
  });
  it("a running card whose case names set A: a view with empty fromCanvas (own controls must not show)", () => {
    expect(view({ pending: "p", outcome: undefined, cases: [caseA()] }, [A])).toEqual({ fromCanvas: {}, notUsed: [] });
  });
  it("notUsed uses the referent when the label is empty", () => {
    expect(view({ cases: [caseB()] }, [setting({ referent: URI_B, kind: "one", label: "", value: "b1" })])!.notUsed).toEqual([URI_B]);
  });
  it("no cases key: no view (unaffected, nothing claimed)", () => {
    expect(view({ cases: undefined, applied_as: "parameter", landed_on: "alpha" })).toBeUndefined();
  });
});

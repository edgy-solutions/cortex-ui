/** The pure canvas-settings rules. Fixtures are COMPOSED (`canvasSettings.fixtures.ts`); expectations are literals. */
import { describe, it, expect } from "vitest";
import {
  barOptions, buildCanvasChange, canvasCardView, canvasHead, canvasProgress, classOf, deriveGlobals, formatLimit,
  noResultSentence, normalizeOutcome, NOT_OFFERED_TEXT, settingLabel, valueLabel,
} from "@/lib/canvasSettings";
import { readCanvasAdmission } from "@/lib/canvasTransport";
import { readControls } from "@/lib/answerControls";
import { c1, c2, c3, c4, c5, c6, card, cDisjoint, cMany, cSearch, REF_A, REF_B } from "@/lib/canvasSettings.fixtures";

const input = (...cs: ReturnType<typeof c1>[]) => cs.map((c) => ({ answerId: c.id, settings: (c.artifact.resolved_intent as { settings: unknown }).settings }));
const ctl = (...cs: ReturnType<typeof c1>[]) => Object.fromEntries(cs.map((c) => [c.id, readControls(c.controls)]));

describe("deriveGlobals", () => {
  it("two cards sharing referent and kind make one setting, whatever the param names", () => {
    const g = deriveGlobals(input(c1(), c2()));
    expect(g).toHaveLength(1);
    expect(g[0]!.referent).toBe(REF_A);
    expect(g[0]!.members.map((m) => [m.answerId, m.param])).toEqual([["c1", "alpha"], ["c2", "beta"]]);
  });
  it("the same param name on a different referent is not a match", () => {
    expect(deriveGlobals(input(c1(), c3()))).toEqual([]);
  });
  it("a param with no referent is never global", () => {
    expect(deriveGlobals(input(c4(), c4()))).toEqual([]);
    const four = { ...c4(), id: "c4b" };
    expect(deriveGlobals([...input(c4()), { answerId: "c4b", settings: (four.artifact.resolved_intent as { settings: unknown }).settings }])).toEqual([]);
  });
  it("one card with two params of one referent and kind is one card, not two members", () => {
    expect(deriveGlobals(input(c5()))).toEqual([]);
    expect(deriveGlobals(input(c5(), c1()))).toEqual([]);
  });
  it("a card that carries two such params is not a member even beside two real members", () => {
    const g = deriveGlobals(input(c1(), c2(), c5()));
    expect(g[0]!.members.map((m) => m.answerId)).toEqual(["c1", "c2"]);
  });
  it("the same kind on another referent, or another kind on the same referent, is its own group", () => {
    const g = deriveGlobals(input(c1(), c2(), cMany("m1"), cMany("m2")));
    expect(g.map((x) => x.kind).sort()).toEqual(["many", "one"]);
  });
  it("the same answer listed twice counts once", () => {
    expect(deriveGlobals([...input(c1()), ...input(c1())])).toEqual([]);
  });
  it("garbage settings are ignored", () => {
    expect(deriveGlobals([{ answerId: "x", settings: "no" }, { answerId: "y", settings: { p: 3 } }, { answerId: "z", settings: null }])).toEqual([]);
  });
});

/** The page's `refers_to` terms: matched BY CLASS; an attribute, a value or no class stays on its card. */
describe("deriveGlobals matches by class", () => {
  const one = (id: string, referent: unknown, name = "p") => card(id, [{ name, referent, options: ["a1", "a2"] }]);
  const pair = (r: unknown) => deriveGlobals(input(one("x1", r), one("x2", r, "q")));

  it("a class named as {class} and the same class as a full URI are one setting, keyed by the class", () => {
    const g = deriveGlobals(input(one("x1", { class: REF_A }), one("x2", REF_A, "q")));
    expect(g).toHaveLength(1);
    expect(g[0]!.referent).toBe(REF_A);
    expect(g[0]!.members.map((m) => [m.answerId, m.param])).toEqual([["x1", "p"], ["x2", "q"]]);
  });
  it("two {class} declarations of one class match; of two classes do not", () => {
    expect(pair({ class: REF_B }).map((x) => x.referent)).toEqual([REF_B]);
    expect(deriveGlobals(input(one("x1", { class: REF_A }), one("x2", { class: REF_B })))).toEqual([]);
  });
  it("an attribute and a value stay on their cards, bare or wrapped", () => {
    expect(pair("attribute")).toEqual([]);
    expect(pair("value")).toEqual([]);
    expect(pair({ class: "attribute" })).toEqual([]);
  });
  it("a short name is not a class: the page names every class by its full URI", () => {
    expect(pair("ClassA")).toEqual([]);
    expect(pair({ class: "ClassA" })).toEqual([]);
  });
  it("an empty or malformed class names none", () => {
    for (const r of ["", " ", "urn: spaced", "urn:x y", " urn:x", "1urn:x", {},{ class: "" }, { class: { class: REF_A } }, { klass: REF_A }, [REF_A], 7, null]) {
      expect(pair(r), JSON.stringify(r)).toEqual([]);
    }
  });
  it("classOf: the two shapes that name a class, and nothing else", () => {
    expect(classOf(REF_A)).toBe(REF_A);
    expect(classOf({ class: REF_B })).toBe(REF_B);
    expect(classOf("http://invented.example/ns#Thing")).toBe("http://invented.example/ns#Thing");
    for (const r of ["attribute", "value", undefined, "", "Thing", { class: "value" }]) expect(classOf(r), String(r)).toBeNull();
  });
});

describe("barOptions", () => {
  const g = () => deriveGlobals(input(c1(), c2(), c6()))[0]!;
  it("offers the values every member allows, labelled by the first member", () => {
    const o = barOptions(g(), ctl(c1(), c2(), c6()));
    expect(o).toEqual({ offered: true, options: [{ value: "a2", label: "Alpha two" }, { value: "a3", label: "Alpha three" }] });
  });
  it("is not offered when a member's controls were not read", () => {
    expect(barOptions(g(), ctl(c1(), c2()))).toEqual({ offered: false, why: "no_options_read" });
  });
  it("is not offered when a member draws a search", () => {
    const gg = deriveGlobals(input(c1(), cSearch()))[0]!;
    expect(barOptions(gg, ctl(c1(), cSearch()))).toEqual({ offered: false, why: "not_a_select" });
  });
  it("is not offered when no value fits every card", () => {
    const gg = deriveGlobals(input(c1(), cDisjoint()))[0]!;
    expect(barOptions(gg, ctl(c1(), cDisjoint()))).toEqual({ offered: false, why: "no_common_value" });
    expect(NOT_OFFERED_TEXT.no_common_value).toMatch(/no value fits every card/);
  });
  it("labels the setting from the first member that serves one", () => {
    expect(settingLabel(g())).toBe("Alpha");
    expect(valueLabel(g(), ctl(c1(), c2(), c6()), "a4")).toBe("Alpha four");
    expect(valueLabel(g(), ctl(c1(), c2(), c6()), "unserved")).toBe("unserved");
  });
});

describe("buildCanvasChange", () => {
  const cur = [{ referent: REF_A, kind: "one", value: "a2" }, { referent: REF_B, kind: "one", value: "a1" }];
  it("sends the whole set with the change replacing its entry", () => {
    const r = buildCanvasChange({ canvasId: "cv", current: cur, change: { referent: REF_A, kind: "one", value: "a3" }, settingVersion: 4, answerIds: ["c1", "c2", "c1"] });
    expect(r.settings).toEqual([{ referent: REF_A, kind: "one", value: "a3" }, { referent: REF_B, kind: "one", value: "a1" }]);
    expect(r.settingVersion).toBe(4);
    expect(r.answerIds).toEqual(["c1", "c2"]);
  });
  it("adds a setting the set did not have", () => {
    const r = buildCanvasChange({ canvasId: "cv", current: [], change: { referent: REF_A, kind: "one", value: "a3" }, settingVersion: 0, answerIds: ["c1"] });
    expect(r.settings).toHaveLength(1);
  });
  it("with no change sends the set as it is", () => {
    expect(buildCanvasChange({ canvasId: "cv", current: cur, settingVersion: 2, answerIds: ["c1"] }).settings).toEqual(cur);
  });
});

describe("outcomes and progress", () => {
  it("an unknown or missing outcome is value_refused", () => {
    expect(normalizeOutcome("novel")).toBe("value_refused");
    expect(normalizeOutcome(undefined)).toBe("value_refused");
    expect(normalizeOutcome(7)).toBe("value_refused");
    for (const o of ["applied", "measure_refused", "failed"]) expect(normalizeOutcome(o)).toBe(o);
  });
  it("counts applied as results land, and names the cards that did not take it", () => {
    const entries = [
      { answerId: "c1", admitted: true }, { answerId: "c2", admitted: true },
      { answerId: "c3", admitted: true }, { answerId: "c4", admitted: false, outcome: "value_refused" },
    ];
    expect(canvasProgress(entries, {})).toEqual({ updated: 1, applied: 0, of: 4, notApplied: ["c4"] });
    expect(canvasProgress(entries, { c1: "applied", c2: "failed" })).toEqual({ updated: 3, applied: 1, of: 4, notApplied: ["c2", "c4"] });
    expect(canvasProgress(entries, { c1: "applied", c2: "applied", c3: "novel" })).toEqual({ updated: 4, applied: 2, of: 4, notApplied: ["c3", "c4"] });
  });
});

describe("canvasCardView", () => {
  const globals = () => deriveGlobals(input(c1(), c2(), c6()));
  const set = [{ referent: REF_A, kind: "one", value: "a3" }, { referent: REF_B, kind: "one", value: "a1" }];
  it("a member holds the canvas value read-only under its own param key", () => {
    const v = canvasCardView("c2", globals(), set, ctl(c1(), c2(), c6()));
    expect(v.fromCanvas).toEqual({ beta: { label: "Alpha", valueLabel: "Alpha three" } });
    expect(v.notUsed).toEqual([]);
  });
  it("a card that is not a member is told the setting is not used", () => {
    expect(canvasCardView("c3", globals(), set, ctl(c1(), c2(), c6())).notUsed).toEqual(["Alpha"]);
  });
  it("an unset global changes nothing on the card", () => {
    expect(canvasCardView("c1", globals(), [], ctl(c1(), c2(), c6()))).toEqual({ fromCanvas: {}, notUsed: [] });
  });
});

describe("canvasHead", () => {
  it("follows the chain on this canvas only, newest last", () => {
    const of = { n1: "base", n2: "n1", x1: "base" };
    expect(canvasHead("base", "cv", { n1: "cv", n2: "cv" }, of)).toBe("n2");
    expect(canvasHead("base", "other", { n1: "cv", n2: "cv" }, of)).toBe("base");
    expect(canvasHead("base", "cv", { n1: "cv", x1: "cv" }, of)).toBe("x1");
  });
  it("survives a cycle", () => {
    expect(canvasHead("a", "cv", { b: "cv", a: "cv" }, { b: "a", a: "b" })).toBe("b");
  });
});

describe("wait sentences and admissions", () => {
  it("names the server's limit, or says it named none", () => {
    expect(formatLimit(125000)).toBe("2:05");
    expect(noResultSentence(125000)).toBe("No result arrived before the server's limit (2:05).");
    expect(noResultSentence(null)).toBe("cortex stopped waiting after 10:00; the server named no limit.");
  });
  it("reads a 200, a stale 409, a refusal and a failure by shape", () => {
    const ok = readCanvasAdmission({ setting_version: 3, admissions: [{ answer_id: "c1", admitted: true, new_answer_id: "n1", deadline_ms: 5000, trace_id: "t1" }] });
    expect(ok).toMatchObject({ kind: "admitted", settingVersion: 3, entries: [{ answerId: "c1", admitted: true, newAnswerId: "n1", deadlineMs: 5000, traceId: "t1" }] });
    const stale = readCanvasAdmission({ detail: { error: "setting_version_stale", setting_version: 7, settings: [{ referent: REF_A, kind: "one", value: "a2" }] } }, 409);
    expect(stale).toEqual({ kind: "conflict", current: { settingVersion: 7, settings: [{ referent: REF_A, kind: "one", value: "a2" }] } });
    expect(readCanvasAdmission({ detail: "no" }, 422).kind).toBe("refused");
    expect(readCanvasAdmission("garbage").kind).toBe("failed");
  });
});

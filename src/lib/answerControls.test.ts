/**
 * The pure side of the live settings controls (#666 9.3). Expectations come from the composed
 * fixtures (`answerControls.fixtures.ts`), never from the code under test.
 */
import { describe, it, expect } from "vitest";
import {
  buildRerunBody, chainHeads, drawAs, offeredValues, readControls, readRerunEnd, readRerunRefusal, rerunAllowed,
  type ControlParam,
} from "./answerControls";
import { readSearchPage } from "./rerunTransport";
import { readAnswerBody } from "./answersWire";
import {
  BOTH, EMPTY_PARAMS, MAIN, MAIN_CONTROL_NAMES, NOT_IN_OPTIONS, NUMBER_OPTION, RERUN_SENTENCE, SECTION_9_3_OWN_EXAMPLE, UNKNOWN_KIND,
} from "./answerControls.fixtures";

const controls = (raw: unknown) => readControls(raw)!;
const opt = (v: unknown) => ({ value: v, label: "L" });

describe("readControls", () => {
  it("absent, not a record, or params not an array reads undefined; params [] is a valid empty block", () => {
    expect(readControls(undefined)).toBeUndefined();
    expect(readControls(null)).toBeUndefined();
    expect(readControls("controls")).toBeUndefined();
    expect(readControls([])).toBeUndefined();
    expect(readControls({ of: "x", params: "nope" })).toBeUndefined();
    const empty = readControls(EMPTY_PARAMS);
    expect(empty).toBeDefined();
    expect(empty!.params).toEqual([]);
  });
  it("reads dimensions (17.8.1 item 4): bad entries dropped, uses kept to strings, label non-string null, absent []", () => {
    const base = { of: "x", params: [] };
    expect(readControls(base)!.dimensions).toEqual([]);
    expect(readControls({ ...base, dimensions: "no" })!.dimensions).toEqual([]);
    const got = readControls({
      ...base,
      dimensions: [
        { dimension: "d1", label: "Dim one", refers_to: { class: "urn:x:A" }, uses: ["p", 3, "q", null] },
        { dimension: "d2", label: 5, refers_to: "attribute", uses: "p" },
        { dimension: "d3" },
        { dimension: "", label: "empty" },
        { label: "no name" },
        "x",
        null,
      ],
    })!.dimensions;
    expect(got).toEqual([
      { dimension: "d1", label: "Dim one", refers_to: { class: "urn:x:A" }, uses: ["p", "q"] },
      { dimension: "d2", label: null, refers_to: "attribute", uses: [] },
      { dimension: "d3", label: null, refers_to: undefined, uses: [] },
    ]);
  });
  it("keeps every param of the fixture, in order", () => {
    expect(controls(MAIN).params.map((p) => p.name)).toEqual(["p_one", "p_search", "p_many"]);
  });
});

describe("drawAs", () => {
  const p = (over: Record<string, unknown>) => ({ name: "n", kind: "one", ...over }) as unknown as ControlParam;
  const table: Array<[string, ControlParam, "select" | "search" | "text"]> = [
    ["one with options", p({ value: "v-a", options: [opt("v-a")] }), "select"],
    ["one with search", p({ value: "s", search: true }), "search"],
    ["unset optional (empty value)", p({ value: "", search: true }), "search"],
    ["unset optional (no value)", p({ options: [opt("v-a")] }), "select"],
    ["many", p({ kind: "many", value: ["a"], options: [opt("a")] }), "text"],
    ["filter", p({ kind: "filter", value: [], search: true }), "text"],
    ["range", p({ kind: "range", value: "1", options: [opt("1")] }), "text"],
    ["unknown kind", p({ kind: "zoom", value: "v-a", options: [opt("v-a")] }), "text"],
    ["both options and search", p({ value: "v-a", options: [opt("v-a")], search: true }), "text"],
    ["neither options nor search", p({ value: "v-a" }), "text"],
    ["search: false and no options", p({ value: "v-a", search: false }), "text"],
    ["a number option value", p({ value: "7", options: [opt(7), opt("8")] }), "text"],
    ["a non-string served value", p({ value: 7, options: [opt("7")] }), "text"],
    ["a null served value", p({ value: null, options: [opt("7")] }), "text"],
    ["options not an array", p({ value: "a", options: "a" }), "text"],
  ];
  it.each(table)("%s -> %s", (_label, param, want) => {
    expect(drawAs(param).as).toBe(want);
  });
  it("text carries a short fixed phrase", () => {
    const d = drawAs(p({ kind: "many", value: [] }));
    expect(d.as === "text" && d.why.length > 0).toBe(true);
  });
  it("the fixtures' edge cases", () => {
    expect(controls(MAIN).params.map((x) => drawAs(x).as)).toEqual(["select", "search", "text"]);
    expect(drawAs(controls(BOTH).params[0]!).as).toBe("text");
    expect(drawAs(controls(NUMBER_OPTION).params[0]!).as).toBe("text");
    expect(drawAs(controls(UNKNOWN_KIND).params[0]!).as).toBe("text");
    expect(controls(SECTION_9_3_OWN_EXAMPLE).params.map((x) => drawAs(x).as)).toEqual(["select", "text"]);
    expect(drawAs(controls(NOT_IN_OPTIONS).params[0]!).as).toBe("select");
  });
});

describe("rerunAllowed", () => {
  it("true only for exactly 'allowed'; otherwise the server's sentence", () => {
    expect(rerunAllowed(controls(MAIN))).toBe(true);
    expect(rerunAllowed(controls(RERUN_SENTENCE))).toBe("The measure changed since this answer.");
    expect(rerunAllowed(controls({ ...MAIN, rerun: "Allowed" }))).toBe("Allowed");
    expect(rerunAllowed(controls({ ...MAIN, rerun: true }))).toBe("re-run not available");
    expect(rerunAllowed(controls({ ...MAIN, rerun: undefined }))).toBe("re-run not available");
  });
});

describe("offeredValues and buildRerunBody", () => {
  const c = controls(MAIN);
  const one = c.params[0]!;
  it("options, the served value and the searched values, and nothing else", () => {
    expect([...offeredValues(one, [])].sort()).toEqual(["v-a", "v-b", "v-c"]);
    expect([...offeredValues(c.params[1]!, ["s-2"])].sort()).toEqual(["s-1", "s-2"]);
    expect([...offeredValues(controls(NOT_IN_OPTIONS).params[0]!, [])].sort()).toEqual(["v-a", "v-b", "v-gone"]);
  });
  it("control: an offered value builds a body with only the control-drawn names", () => {
    const body = buildRerunBody(c, { p_one: "v-b" }, {});
    expect(body).toEqual({ of: "ans-a", bindings: { p_one: "v-b", p_search: "s-1" } });
    expect(Object.keys(body!.bindings).sort()).toEqual([...MAIN_CONTROL_NAMES].sort());
    // No `filters` key in step 2: left out keeps the stored filters and `[]` clears them (architect), and
    // cortex draws no filter control yet, so it must neither clear nor restate them.
    expect("filters" in body!).toBe(false);
    expect(Object.keys(body!).sort()).toEqual(["bindings", "of"]);
  });
  it("a value the server did not offer builds nothing", () => {
    expect(buildRerunBody(c, { p_one: "v-zzz" }, {})).toBeNull();
    expect(buildRerunBody(c, { p_one: "" }, {})).toBeNull();
    expect(buildRerunBody(c, { p_search: "s-9" }, {})).toBeNull();
  });
  it("a searched value is offered only for ITS param", () => {
    expect(buildRerunBody(c, { p_search: "s-9" }, { p_search: ["s-9"] })).toEqual({ of: "ans-a", bindings: { p_one: "v-a", p_search: "s-9" } });
    expect(buildRerunBody(c, { p_search: "s-9" }, { p_one: ["s-9"] })).toBeNull();
  });
  it("a chosen name that is not drawn as a control builds nothing", () => {
    expect(buildRerunBody(c, { p_many: "m-1" }, {})).toBeNull();
    expect(buildRerunBody(c, { nope: "x" }, {})).toBeNull();
  });
  it("a text-drawn param is never sent, even when its served value is a string the server offered", () => {
    // MAIN's only text-drawn param (p_many) has a list value, which no binding could carry anyway, so
    // it cannot tell "left out because text-drawn" from "left out because not a string". These can:
    // each serves a plain string value that is also among its own options.
    for (const fx of [UNKNOWN_KIND, BOTH]) {
      const u = controls(fx);
      expect(drawAs(u.params[0]).as).toBe("text");
      expect(typeof u.params[0].value).toBe("string");
      expect(buildRerunBody(u, {}, {})).toEqual({ of: fx.of, bindings: {} });
    }
  });
  it("an unset optional is left out, not sent empty", () => {
    const u = controls({ ...MAIN, params: [{ name: "p_o", kind: "one", value: "", options: [opt("v-a")] }] });
    expect(buildRerunBody(u, {}, {})).toEqual({ of: "ans-a", bindings: {} });
  });
});

describe("readRerunEnd", () => {
  it("reads the final_payload data's three outcomes", () => {
    for (const outcome of ["applied", "value_refused", "measure_refused", "failed"]) {
      expect(readRerunEnd({ id: "n", rerun_of: "o", outcome })).toEqual({ id: "n", rerun_of: "o", outcome });
    }
  });
  it("\"failed\" (proposed by Lane 1) reads as failed, never as value_refused", () => {
    expect(readRerunEnd({ id: "n", rerun_of: "o", outcome: "failed" })!.outcome).toBe("failed");
  });
  it("an unknown or missing outcome reads as value_refused", () => {
    expect(readRerunEnd({ id: "n", rerun_of: "o", outcome: "mystery" })!.outcome).toBe("value_refused");
    expect(readRerunEnd({ id: "n", rerun_of: "o" })!.outcome).toBe("value_refused");
    expect(readRerunEnd({ id: "n", rerun_of: "o", outcome: 1 })!.outcome).toBe("value_refused");
  });
  it("null without a non-empty id and rerun_of", () => {
    expect(readRerunEnd({ id: "", rerun_of: "o", outcome: "applied" })).toBeNull();
    expect(readRerunEnd({ id: "n", rerun_of: 3, outcome: "applied" })).toBeNull();
    expect(readRerunEnd("end")).toBeNull();
    expect(readRerunEnd(null)).toBeNull();
  });
});

describe("readRerunRefusal", () => {
  it("422 keys on detail.cause rerun_body_refused: the wire shape {cause, message}; a sentence wins over the code", () => {
    expect(readRerunRefusal(422, { detail: { cause: "rerun_body_refused", message: "unknown key in rerun" } })).toEqual({ kind: "body_refused", reason: "unknown key in rerun" });
    expect(readRerunRefusal(422, { detail: { cause: "rerun_body_refused" } })).toEqual({ kind: "body_refused", reason: "rerun_body_refused" });
  });
  it("422 rerun_off is other, with the server's sentence, or its code when none is sent", () => {
    expect(readRerunRefusal(422, { detail: { cause: "rerun_off", message: "re-running an answer is not enabled" } })).toEqual({ kind: "other", status: 422, reason: "re-running an answer is not enabled" });
    expect(readRerunRefusal(422, { detail: { cause: "rerun_off" } })).toEqual({ kind: "other", status: 422, reason: "rerun_off" });
    expect(readRerunRefusal(422, { detail: { error: "rerun_off" } })).toEqual({ kind: "other", status: 422, reason: "rerun_off" });
  });
  it("422 whose detail.cause is different, or sits elsewhere, is other", () => {
    expect(readRerunRefusal(422, { detail: { cause: "something_else" } })).toEqual({ kind: "other", status: 422, reason: "something_else" });
    expect(readRerunRefusal(422, { cause: "rerun_body_refused", detail: "x" })).toEqual({ kind: "other", status: 422, reason: "x" });
    expect(readRerunRefusal(422, { detail: { error: "rerun_body_refused", message: "m" } })).toEqual({ kind: "other", status: 422, reason: "m" });
  });
  it("404 is not_here, with the server's detail if any", () => {
    expect(readRerunRefusal(404, { detail: "no such answer" })).toEqual({ kind: "not_here", reason: "no such answer" });
    expect(readRerunRefusal(404, null)).toEqual({ kind: "not_here", reason: "" });
  });
  it("409 detail.cause rerun_not_newest names the newest id in detail.newest", () => {
    expect(readRerunRefusal(409, { detail: { cause: "rerun_not_newest", newest: "n3", message: "only the newest answer is re-run" } })).toEqual({ kind: "not_newest", newest: "n3", reason: "only the newest answer is re-run" });
    expect(readRerunRefusal(409, { detail: { cause: "rerun_not_newest", message: "only the newest answer is re-run" } })).toEqual({ kind: "not_newest", newest: null, reason: "only the newest answer is re-run" });
  });
  it("wrong key: {detail:{error:'rerun_not_newest'}} at 409 is other, so the key is cause", () => {
    expect(readRerunRefusal(409, { detail: { error: "rerun_not_newest", newest: "n1" } })).toEqual({ kind: "other", status: 409, reason: "rerun_not_newest" });
  });
  it("a 409 whose detail.cause is different yields no newest id", () => {
    expect(readRerunRefusal(409, { detail: { cause: "busy", newest: "n9" } })).toEqual({ kind: "other", status: 409, reason: "busy" });
    expect(readRerunRefusal(409, { cause: "rerun_not_newest", newest: "n1", detail: "d" })).toEqual({ kind: "other", status: 409, reason: "d" });
  });
  it("any other status is other: no wording invented", () => {
    expect(readRerunRefusal(500, undefined)).toEqual({ kind: "other", status: 500, reason: "" });
  });
});

describe("chainHeads", () => {
  it("a three-link chain and an unrelated id: only the newest link and the unrelated survive, in input order", () => {
    // c re-ran b, b re-ran a.
    expect(chainHeads(["x", "c", "b", "a"], { b: "a", c: "b" })).toEqual(["x", "c"]);
  });
  it("no chains: every id", () => {
    expect(chainHeads(["a", "b"], {})).toEqual(["a", "b"]);
  });
});

describe("readSearchPage", () => {
  it("drops entries without string value and label, and reads next only as a non-empty string", () => {
    expect(readSearchPage({ values: [{ value: "a", label: "A" }, { value: 1, label: "B" }, { value: "c" }, null], next: "cur" })).toEqual({ values: [{ value: "a", label: "A" }], next: "cur" });
    expect(readSearchPage({ values: [], next: "" })!.next).toBeNull();
    expect(readSearchPage({ values: [], next: 5 })!.next).toBeNull();
    expect(readSearchPage({ values: [] })!.next).toBeNull();
  });
  it("reads no count, even when one is sent", () => {
    const page = readSearchPage({ values: [{ value: "a", label: "A" }], total: 9, count: 9, next: "c" })!;
    expect(Object.keys(page).sort()).toEqual(["next", "values"]);
    expect(JSON.stringify(page)).not.toContain("9");
  });
  it("null when it is not a page", () => {
    expect(readSearchPage(null)).toBeNull();
    expect(readSearchPage({ values: "x" })).toBeNull();
  });
});

describe("readAnswerBody and the controls key", () => {
  const raw = (extra: Record<string, unknown>) => ({ id: "a", rendered_output: null, routing: null, resolved_intent: {}, ...extra });
  it("a body with the key carries it through raw; without, the object has no such key", () => {
    const withKey = readAnswerBody(raw({ controls: MAIN }), "a")!;
    expect("controls" in withKey).toBe(true);
    expect(withKey.controls).toBe(MAIN);
    const without = readAnswerBody(raw({}), "a")!;
    expect("controls" in without).toBe(false);
  });
  it("rerun_of and outcome travel raw beside controls, only when the body has the key", () => {
    const re = readAnswerBody(raw({ rerun_of: "ans-0", outcome: "applied" }), "a")!;
    expect([re.rerun_of, re.outcome]).toEqual(["ans-0", "applied"]);
    const nul = readAnswerBody(raw({ rerun_of: null, outcome: null }), "a")!;
    expect(nul.rerun_of).toBeNull();
    const none = readAnswerBody(raw({}), "a")!;
    expect("rerun_of" in none || "outcome" in none).toBe(false);
  });
  it("an explicit null is still the key", () => {
    expect("controls" in readAnswerBody(raw({ controls: null }), "a")!).toBe(true);
  });
});

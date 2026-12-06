/** The wire readers for body B and the change reply (17.8.1). Composed fixtures; expectations are literals. */
import { describe, it, expect } from "vitest";
import { normalizeAppliedAs, readCanvasReply, readCanvasState } from "@/lib/canvasTransport";
import { REF_A, REF_B, URI_A, URI_B, servedCard, servedCase, servedSetting, servedState } from "@/lib/canvasSettings.fixtures";

const one = (card: Record<string, unknown>) => readCanvasState(servedState({ cards: [servedCard(card)] }))!.cards[0]!;
const oneSetting = (s: Record<string, unknown>) => readCanvasState(servedState({ settings: [servedSetting(s)] }))!.settings[0]!;

describe("readCanvasState", () => {
  it("reads a full body: two settings, four cards, one per phase", () => {
    const raw = servedState({
      setting_version: 4,
      settings: [
        servedSetting(),
        servedSetting({ referent: REF_B, kind: "many", label: "Beta", value: null, value_label: null, offered: [], not_offered: "search" }),
      ],
      cards: [
        servedCard({ item_id: "r", head: "r2", pending: "r3", deadline_ms: 5000, outcome: undefined }),
        servedCard({ item_id: "f", head: "f2", outcome: "applied", reason: "ok", trace_id: "t1" }),
        servedCard({ item_id: "n", head: "n1", outcome: undefined, cases: [servedCase({ applied_as: "filter", landed_on: "dim" })] }),
        servedCard({ item_id: "u", head: "u1", outcome: undefined, cases: [servedCase({ applied_as: "unaffected", landed_on: "" })] }),
      ],
    });
    expect(readCanvasState(raw)).toEqual({
      settingVersion: 4,
      settings: [
        { referent: REF_A, kind: "one", label: "Alpha", value: "a1", valueLabel: "Alpha one", offered: [{ value: "a1", label: "Alpha one" }, { value: "a2", label: "Alpha two" }, { value: "a3", label: "Alpha three" }] },
        { referent: REF_B, kind: "many", label: "Beta", value: null, valueLabel: null, offered: [], notOffered: "search" },
      ],
      cards: [
        { itemId: "r", head: "r2", pending: "r3", deadlineMs: 5000, cases: [{ referent: REF_A, kind: "one", appliedAs: "parameter", landedOn: "alpha" }], traceId: null },
        { itemId: "f", head: "f2", pending: null, deadlineMs: null, cases: [{ referent: REF_A, kind: "one", appliedAs: "parameter", landedOn: "alpha" }], outcome: "applied", reason: "ok", traceId: "t1" },
        { itemId: "n", head: "n1", pending: null, deadlineMs: null, cases: [{ referent: REF_A, kind: "one", appliedAs: "filter", landedOn: "dim" }], traceId: null },
        { itemId: "u", head: "u1", pending: null, deadlineMs: null, cases: [{ referent: REF_A, kind: "one", appliedAs: "unaffected", landedOn: null }], traceId: null },
      ],
    });
  });
  it("is null for a non-record, and for a missing or negative setting_version", () => {
    for (const r of [null, undefined, "x", 7, [], [servedState()]]) expect(readCanvasState(r), JSON.stringify(r)).toBeNull();
    expect(readCanvasState(servedState({ setting_version: undefined }))).toBeNull();
    expect(readCanvasState(servedState({ setting_version: -1 }))).toBeNull();
    expect(readCanvasState(servedState({ setting_version: "3" }))).toBeNull();
    expect(readCanvasState(servedState({ setting_version: NaN }))).toBeNull();
    expect(readCanvasState(servedState({ setting_version: 0 }))).not.toBeNull();
  });
  it("settings and cards that are not arrays are empty", () => {
    expect(readCanvasState({ setting_version: 1, settings: "x", cards: {} })).toEqual({ settingVersion: 1, settings: [], cards: [] });
  });
  it("a setting needs a non-empty referent and kind", () => {
    const s = readCanvasState(servedState({ settings: [servedSetting({ referent: "" }), servedSetting({ kind: "" }), servedSetting({ referent: 3 }), null, "x", servedSetting()] }))!;
    expect(s.settings).toHaveLength(1);
  });
  it("an empty value or value_label is null; a non-string label is empty", () => {
    expect(oneSetting({ value: "", value_label: "" })).toMatchObject({ value: null, valueLabel: null });
    expect(oneSetting({ label: 4 }).label).toBe("");
  });
  it("offered: bad entries are dropped and a missing label falls back to the value", () => {
    expect(oneSetting({ offered: [{ value: "x", label: "X" }, { value: "y" }, { value: 3 }, null, "z", { label: "no value" }] }).offered).toEqual([{ value: "x", label: "X" }, { value: "y", label: "y" }]);
    expect(oneSetting({ offered: "no" }).offered).toEqual([]);
  });
  it("not_offered is an absent key unless it is a non-empty string", () => {
    expect("notOffered" in oneSetting({})).toBe(false);
    expect("notOffered" in oneSetting({ not_offered: "" })).toBe(false);
    expect("notOffered" in oneSetting({ not_offered: 3 })).toBe(false);
    expect(oneSetting({ not_offered: "search" }).notOffered).toBe("search");
  });
  it("a card with no item_id is dropped; a duplicate item_id is dropped, first wins", () => {
    const s = readCanvasState(servedState({ cards: [servedCard({ item_id: "" }), servedCard({ item_id: undefined }), servedCard({ item_id: "a", head: "first" }), servedCard({ item_id: "a", head: "second" })] }))!;
    expect(s.cards.map((c) => [c.itemId, c.head])).toEqual([["a", "first"]]);
  });
  it("a missing head is the item id; an empty pending is null", () => {
    expect(one({ item_id: "z", head: undefined }).head).toBe("z");
    expect(one({ item_id: "z", head: "" }).head).toBe("z");
    expect(one({ pending: "" }).pending).toBeNull();
    expect(one({ pending: "p1" }).pending).toBe("p1");
  });
  it("deadline_ms is a finite number >= 0, else null", () => {
    expect(one({ deadline_ms: 0 }).deadlineMs).toBe(0);
    expect(one({ deadline_ms: 1500 }).deadlineMs).toBe(1500);
    for (const d of [-1, NaN, Infinity, "5", null, undefined]) expect(one({ deadline_ms: d }).deadlineMs, String(d)).toBeNull();
  });
  const cases = (c: unknown) => one({ cases: c }).cases;
  it("a card with no cases key reads as []", () => {
    expect(cases(undefined)).toEqual([]);
    for (const c of ["x", 3, null, {}]) expect(cases(c), JSON.stringify(c)).toEqual([]);
  });
  it("a malformed case is dropped: missing or empty referent or kind, or not a record", () => {
    const got = cases([servedCase({ referent: undefined }), servedCase({ referent: "" }), servedCase({ kind: "" }), servedCase({ kind: 3 }), null, "x", servedCase({ referent: URI_A })]);
    expect(got).toEqual([{ referent: URI_A, kind: "one", appliedAs: "parameter", landedOn: "alpha" }]);
  });
  it("a duplicate (referent, kind) is dropped, the first wins; the same referent with another kind is kept", () => {
    const got = cases([servedCase({ referent: URI_A, landed_on: "first" }), servedCase({ referent: URI_A, landed_on: "second", applied_as: "filter" }), servedCase({ referent: URI_A, kind: "many", landed_on: "third" })]);
    expect(got.map((c) => [c.referent, c.kind, c.landedOn, c.appliedAs])).toEqual([[URI_A, "one", "first", "parameter"], [URI_A, "many", "third", "parameter"]]);
  });
  it("applied_as in a case: only parameter and filter are kept", () => {
    for (const a of ["dimension", undefined, "", 3, "Parameter", "value_refused"]) expect(cases([servedCase({ applied_as: a })])[0]!.appliedAs, String(a)).toBe("unaffected");
    expect(cases([servedCase({ applied_as: "filter" })])[0]!.appliedAs).toBe("filter");
    expect(normalizeAppliedAs("parameter")).toBe("parameter");
    expect(normalizeAppliedAs({})).toBe("unaffected");
  });
  it("a per-card applied_as/landed_on with no cases is ignored", () => {
    const c = one({ cases: undefined, applied_as: "parameter", landed_on: "alpha" });
    expect(c.cases).toEqual([]);
    expect("appliedAs" in c).toBe(false);
    expect("landedOn" in c).toBe(false);
  });
  it("landed_on in a case: empty or non-string is null", () => {
    for (const l of ["", undefined, 3, null]) expect(cases([servedCase({ applied_as: "unaffected", landed_on: l })])[0]!.landedOn, String(l)).toBeNull();
    expect(cases([servedCase({ referent: URI_B, landed_on: "d" })])[0]!.landedOn).toBe("d");
  });
  it("outcome, reason and trace_id: empty is null or absent", () => {
    const c = one({ outcome: "", reason: "", trace_id: "" });
    expect("outcome" in c).toBe(false);
    expect("reason" in c).toBe(false);
    expect(c.traceId).toBeNull();
  });
});

describe("readCanvasReply", () => {
  it("a 200 body is state", () => {
    const r = readCanvasReply(servedState({ setting_version: 2 }), 200);
    expect(r.kind).toBe("state");
    if (r.kind === "state") expect(r.state.settingVersion).toBe(2);
    expect(readCanvasReply(servedState()).kind).toBe("state");
  });
  it("a stale 409 with a body is a conflict carrying that body's state", () => {
    const body = servedState({ setting_version: 9, cards: [servedCard({ item_id: "k" })] });
    const r = readCanvasReply({ detail: { error: "setting_version_stale", ...body } }, 409);
    expect(r.kind).toBe("conflict");
    if (r.kind === "conflict") expect(r.state).toEqual(readCanvasState(body));
  });
  it("a stale 409 with no valid body is refused", () => {
    expect(readCanvasReply({ detail: { error: "setting_version_stale" } }, 409)).toMatchObject({ kind: "refused", status: 409 });
    expect(readCanvasReply({ detail: { error: "setting_version_stale", setting_version: -1 } }, 409).kind).toBe("refused");
  });
  it("a 403 with a string detail is refused with that reason", () => {
    expect(readCanvasReply({ detail: "no" }, 403)).toEqual({ kind: "refused", status: 403, reason: "no" });
  });
  it("a refusal with no sentence reads the server's code verbatim: detail.cause, detail.error, error, cause", () => {
    expect(readCanvasReply({ detail: { error: "x_off" } }, 422)).toEqual({ kind: "refused", status: 422, reason: "x_off" });
    expect(readCanvasReply({ detail: { cause: "y_off" } }, 422)).toEqual({ kind: "refused", status: 422, reason: "y_off" });
    expect(readCanvasReply({ detail: { cause: "c", error: "e" } }, 422)).toMatchObject({ reason: "c" });
    expect(readCanvasReply({ error: "top_e" }, 422)).toMatchObject({ reason: "top_e" });
    expect(readCanvasReply({ cause: "top_c" }, 422)).toMatchObject({ reason: "top_c" });
    expect(readCanvasReply({ detail: { error: "" } }, 422)).toMatchObject({ reason: "" });
  });
  it("a sentence beats a code", () => {
    expect(readCanvasReply({ detail: { cause: "x_off", message: "not enabled" } }, 422)).toMatchObject({ reason: "not enabled" });
    expect(readCanvasReply({ detail: { error: "x_off", reason: "sentence" } }, 422)).toMatchObject({ reason: "sentence" });
  });
  it("a 200 that is not body B is failed", () => {
    expect(readCanvasReply("garbage", 200)).toEqual({ kind: "failed", message: "The canvas settings response could not be read." });
    expect(readCanvasReply({ ok: true }).kind).toBe("failed");
  });
});

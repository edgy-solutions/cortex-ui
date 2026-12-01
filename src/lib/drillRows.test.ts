import { describe, expect, it } from "vitest";
import {
  DRILL_PAGE_MAX,
  drillCell,
  drillCellIsNumber,
  drillCountNote,
  drillPageParams,
  readDrillPage,
  readDrillRefusal,
  readDrillTargets,
  readDrillUnavailable,
} from "./drillRows";
import {
  DRILL_EDGE,
  DRILL_MEMBER_A,
  DRILL_MEMBER_B,
  DRILL_PROVENANCE,
  DRILL_SINK,
  FLOW_ROWS,
  FLOW_ROWS_NO_AS_OF,
  POLICY_DETAIL,
  REFUSALS,
  drillPage,
  refusal,
} from "./drillRows.fixtures";

describe("what an answer offers", () => {
  it("offers each edge, then its sink's members, with the served counts (a 0 is a count)", () => {
    expect(readDrillTargets({ archetype: "X", rows: FLOW_ROWS })).toEqual([
      { path: ["PRG-B", "1.1"], drill: DRILL_EDGE, rowCount: 3 },
      { path: ["PRG-B", "other"], drill: DRILL_SINK, rowCount: 2 },
      { path: ["PRG-B", "1.2"], drill: DRILL_MEMBER_A, rowCount: 2 },
      { path: ["PRG-B", "1.3"], drill: DRILL_MEMBER_B, rowCount: 0 },
    ]);
  });

  it("offers nothing when the read had no as-of, and repeats the served reason", () => {
    expect(readDrillTargets({ rows: FLOW_ROWS_NO_AS_OF })).toEqual([]);
    expect(readDrillUnavailable({ drill_unavailable: "as_of_unavailable" })).toBe("as_of_unavailable");
    expect(readDrillUnavailable({})).toBeNull();
    expect(readDrillUnavailable(undefined)).toBeNull();
  });

  it("offers a ranked row by its name, and its nested members under it", () => {
    const member = { label: "m", row_count: 1, drill: "c" };
    const rows = [
      { entity_id: "1", entity_name: "Alpha", row_count: 2, drill: "a" },
      { entity_id: "2", entity_name: "Rest", row_count: 3, drill: "b", members: [member] },
    ];
    expect(readDrillTargets({ rows }).map((t) => [t.path, t.drill])).toEqual([
      [["Alpha"], "a"],
      [["Rest"], "b"],
      [["Rest", "m"], "c"],
    ]);
  });

  it("offers a period's evidence under the period, by the series' served label, else its key", () => {
    const rows = [{ period: "P03", cpi: 0.9, evidence: { cpi: { row_count: 4, drill: "a" }, spi: { row_count: 5, drill: "b" } } }];
    expect(readDrillTargets({ series: [{ key: "cpi", label: "CPI" }, { key: "spi" }], rows }).map((t) => [t.path, t.rowCount])).toEqual([
      [["P03", "CPI"], 4],
      [["P03", "spi"], 5],
    ]);
  });

  it("offers a walk's two ends by their labels, else by which end they are", () => {
    const walk = { start: { label: "Budget", value: 1, row_count: 1, drill: "a" }, end: { value: 2, row_count: 0, drill: "b" } };
    expect(readDrillTargets({ walk }).map((t) => t.path)).toEqual([["Budget"], ["end"]]);
  });

  it("a nameless row is named by its place, and the answer itself as the answer", () => {
    const t = { row_count: 1, drill: "d" };
    expect(readDrillTargets({ rows: [{}, t] })[0].path).toEqual(["rows 2"]);
    expect(readDrillTargets({ rows: [{}, { cpi: t }] })[0].path).toEqual(["rows 2", "cpi"]);
    expect(readDrillTargets({ label: "not this", ...t })[0].path).toEqual(["this answer"]);
    expect(readDrillTargets({ rows: [{ target: ["a", 1], ...t }] })[0].path).toEqual(["rows 1"]);
    expect(readDrillTargets({ rows: [{ target: [], ...t }] })[0].path).toEqual(["rows 1"]);
  });

  it.each(["no prefix at all", " leading and trailing ", "fd2.x", "{\"as_of\":1}"])("carries %j byte for byte", (drill) => {
    expect(readDrillTargets({ rows: [{ target: ["a"], drill, row_count: 1 }] })[0].drill).toBe(drill);
    expect(drillPageParams(drill, 0).drill).toBe(drill);
  });

  it("a field that is only NAMED drill is no target: the engine serves it with a count", () => {
    const rows = [{ target: ["a"], drill: "3/8 in" }, { target: ["b"], row_count: 2 }, { target: ["c"], drill: "d", row_count: 1 }];
    expect(readDrillTargets({ rows }).map((t) => t.path)).toEqual([["c"]]);
  });

  it("skips a drill that is not a non-empty string, and keeps the amounts after it", () => {
    const good = { target: ["a"], drill: "d", row_count: null };
    const skipped = [null, "x", ...["", 4, null, { row_count: 1 }].map((drill) => ({ target: ["b"], drill, row_count: 1 }))];
    expect(readDrillTargets({ rows: [...skipped, good] })).toEqual([{ path: ["a"], drill: "d", rowCount: null }]);
    for (const v of [null, undefined, "x", [good]]) expect(readDrillTargets(v)).toEqual([]);
  });

  it("the answers inside an answer are not its own", () => {
    const t = { row_count: 1, drill: "d" };
    expect(readDrillTargets({ components: [{ rows: [{ label: "a", ...t }] }] })).toEqual([]);
  });

  it("a count that is not a whole number is no count", () => {
    for (const row_count of [-1, 1.5, "3", null]) expect(readDrillTargets({ rows: [{ target: ["a"], drill: "d", row_count }] })[0].rowCount).toBeNull();
  });
});

describe("the page request", () => {
  it("is exactly the three keys the verb takes", () => {
    expect(Object.keys(drillPageParams("d", 100, 25))).toEqual(["drill", "offset", "limit"]);
    expect(drillPageParams("d", 100, 25)).toStrictEqual({ drill: "d", offset: 100, limit: 25 });
    expect(drillPageParams("d", 0)).toStrictEqual({ drill: "d", offset: 0, limit: 50 });
  });

  it.each([
    [0, 1],
    [-4, 1],
    [1, 1],
    [500, 500],
    [501, 500],
    [7.9, 7],
  ])("limit %s is asked as %s", (asked, sent) => {
    expect(DRILL_PAGE_MAX).toBe(500);
    expect(drillPageParams("d", 0, asked).limit).toBe(sent);
  });

  it("offset never goes below 0", () => {
    expect(drillPageParams("d", -3).offset).toBe(0);
  });
});

describe("the page", () => {
  it("reads the columns, rows, total, offset, downloads and provenance as served", () => {
    const body = drillPage(120, 50, 50);
    expect(readDrillPage(body)).toEqual({
      ok: true,
      provenance: DRILL_PROVENANCE,
      columns: body.columns,
      rows: body.rows,
      totalCount: 120,
      offset: 50,
      downloads: [{ label: "CSV", format: "csv" }],
    });
  });

  it("an empty page at offset 0, and one past the end, are pages", () => {
    expect(readDrillPage(drillPage(0, 0, 50))).toMatchObject({ ok: true, totalCount: 0, rows: [] });
    expect(readDrillPage(drillPage(3, 50, 50))).toMatchObject({ ok: true, totalCount: 3, offset: 50, rows: [] });
  });

  it("offers only the downloads served: none, absent and malformed", () => {
    const of = (downloads: unknown) => {
      const read = readDrillPage({ ...drillPage(1, 0, 50), downloads });
      return read.ok ? read.downloads : read.detail;
    };
    expect(of([])).toEqual([]);
    expect(of(undefined)).toEqual([]);
    expect(of([{ label: "X" }, null, { format: "xlsx" }])).toEqual([{ label: "xlsx", format: "xlsx" }]);
  });

  it("a column with no label is headed by its name", () => {
    const read = readDrillPage({ ...drillPage(1, 0, 50), columns: [{ name: "acwp" }] });
    expect(read.ok && read.columns).toEqual([{ name: "acwp", label: "acwp" }]);
  });

  it.each<[string, unknown, string]>([
    ["not an object", [], "the page is not an object"],
    ["no columns", { ...drillPage(1, 0, 50), columns: undefined }, "columns is missing, not a list, or empty"],
    ["empty columns", { ...drillPage(1, 0, 50), columns: [] }, "columns is missing, not a list, or empty"],
    ["an unnamed column", { ...drillPage(1, 0, 50), columns: [{ label: "x" }] }, "a column has no name"],
    ["no rows", { ...drillPage(1, 0, 50), rows: undefined }, "rows is not a list of rows"],
    ["a row that is a list", { ...drillPage(1, 0, 50), rows: [[1]] }, "rows is not a list of rows"],
    ["no total", { ...drillPage(1, 0, 50), total_count: undefined }, "total_count is not a whole number"],
    ["a negative offset", { ...drillPage(1, 0, 50), offset: -1 }, "offset is not a whole number"],
    ["more rows than the total", { ...drillPage(3, 0, 50), total_count: 2 }, "rows 1 to 3 do not fit a total of 2"],
  ])("refuses %s", (_name, body, detail) => {
    expect(readDrillPage(body)).toEqual({ ok: false, detail });
  });
});

describe("a cell", () => {
  it("is the exact string twin, never the float beside it", () => {
    // Past 2^53 the float has already lost the cents the string keeps.
    expect(drillCell({ acwp: 9007199254740993, acwp_exact: "9007199254740993.07" }, "acwp")).toBe("9007199254740993.07");
  });

  it.each<[unknown, string | null]>([
    [null, null],
    [undefined, null],
    [0, "0"],
    [false, "false"],
    ["", ""],
    ["2026-11-01", "2026-11-01"],
    [["a", null, "b"], "a; ; b"],
    [{ k: 1, j: null }, "k: 1; j: "],
  ])("%j shows %j", (v, shown) => {
    expect(drillCell({ c: v }, "c")).toBe(shown);
  });

  it("a null money cell is absent, twin included", () => {
    expect(drillCell({ acwp: null, acwp_exact: null }, "acwp")).toBeNull();
  });

  it("is a number by the column's own value", () => {
    expect(drillCellIsNumber({ a: 0, a_exact: "0.00" }, "a")).toBe(true);
    expect(drillCellIsNumber({ a: "1" }, "a")).toBe(false);
  });
});

describe("the answer's count beside the page's", () => {
  it("says nothing when they agree or the answer had none", () => {
    expect(drillCountNote({ rowCount: 3 }, { totalCount: 3 })).toBeNull();
    expect(drillCountNote({ rowCount: 0 }, { totalCount: 0 })).toBeNull();
    expect(drillCountNote({ rowCount: null }, { totalCount: 3 })).toBeNull();
  });

  it("names both when they differ, a served 0 included", () => {
    expect(drillCountNote({ rowCount: 0 }, { totalCount: 2 })).toBe("The answer counted 0 rows under this amount; the server now reads 2.");
    expect(drillCountNote({ rowCount: 1 }, { totalCount: 0 })).toBe("The answer counted 1 row under this amount; the server now reads 0.");
  });
});

describe("a refusal", () => {
  it.each(REFUSALS)("$name is drawn as served", ({ status, detail, says }) => {
    expect(readDrillRefusal(refusal(status, detail))).toMatchObject({ status, message: says, policy: null });
  });

  it("only the one carrying an as-of pair has one, and a null data as-of is kept", () => {
    const moved = REFUSALS.find((r) => r.name === "as_of_moved")!;
    expect(readDrillRefusal(refusal(409, moved.detail))?.asOf).toEqual({ answer: "2026-11-01T00:00:00Z", data: "2026-11-02T00:00:00Z" });
    expect(readDrillRefusal(refusal(409, { ...(moved.detail as object), data_as_of: null }))?.asOf).toEqual({ answer: "2026-11-01T00:00:00Z", data: null });
    for (const r of REFUSALS) if (r !== moved) expect(readDrillRefusal(refusal(r.status, r.detail))?.asOf, r.name).toBeNull();
  });

  it("reads the keys, not the code", () => {
    const d = { error: "a_code_not_seen_before", message: "m", answer_as_of: "A", data_as_of: "B" };
    expect(readDrillRefusal(refusal(418, d))).toMatchObject({ message: "m", asOf: { answer: "A", data: "B" } });
  });

  it("falls back to the code, then the status line", () => {
    expect(readDrillRefusal(refusal(403, { error: "only_a_code" }))?.message).toBe("only_a_code");
    expect(readDrillRefusal(refusal(502, undefined, "Bad Gateway"))?.message).toBe("502 Bad Gateway");
    expect(readDrillRefusal({ response: { status: 500 } })?.message).toBe("500");
  });

  it("carries the policy envelope", () => {
    expect(readDrillRefusal(refusal(403, POLICY_DETAIL))?.policy?.refusal.missing_binding).toBe("program:PRG-B#viewer");
  });

  it("a network failure is not a refusal", () => {
    for (const e of [new Error("Network Error"), null, "x", { response: {} }]) expect(readDrillRefusal(e)).toBeNull();
  });
});

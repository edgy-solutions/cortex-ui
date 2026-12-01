/**
 * The `drill` token is drawn nowhere, at any depth; `row_count` is drawn under one label.
 *
 * The sweep takes every packaged archetype's own fixtures, puts a token in EVERY object of the
 * payload, and requires it to be absent from the drawn markup. Each surface that prints unknown keys
 * is also drawn with the same value under another key, which it must show: without that arm a
 * surface that printed nothing at all would pass.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ARCHETYPE_PACKAGES } from "@/archetypes/registry";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { StructuredFields } from "@/archetypes/StructuredFields";
import { RawFields } from "@/archetypes/RawFields";
import { ContributionRanking } from "@/archetypes/contribution-ranking/Card";
import { HoverContent } from "@/archetypes/flow-decomposition/Card";
import { readFlowTable } from "@/archetypes/flow-decomposition/contract";
import { clone as cloneRows, plain, plainRows } from "@/archetypes/flow-decomposition/fixtures";
import { Waterfall } from "@/archetypes/waterfall/Card";
import { good as walk } from "@/archetypes/waterfall/fixtures";
import { pointText } from "@/archetypes/multi-series/contract";
import { OptionValue } from "@/archetypes/workflow-case/OptionValue";
import { InstancesByPropertyView } from "@/components/InstancesByProperty/InstancesByPropertyView";
import { normalizeChartData } from "@/components/mesh/ChartWidget";
import { flattenPayload } from "./cardExport";
import { keyLabel, readRowCount, rowCountText, visibleKeys, withoutOpaque } from "./amountKeys";

afterEach(cleanup);

const TOKEN = "fd1.OPAQUE-TOKEN";

/** The value with `key: TOKEN` in every object, and how many objects that was. */
function inject(v: unknown, key: string, seen: { n: number }): unknown {
  if (Array.isArray(v)) return v.map((x) => inject(x, key, seen));
  if (typeof v !== "object" || v === null) return v;
  seen.n += 1;
  return { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inject(x, key, seen)])), [key]: TOKEN };
}

const NESTED = {
  rows: [{ name: "a", evidence: { cpi: { row_count: 2, drill: TOKEN } } }],
  walk: { start: { row_count: 0, drill: TOKEN } },
  drill: TOKEN,
};

describe("the rule", () => {
  it("drops the key at any depth and keeps the rest, in order", () => {
    expect(visibleKeys({ b: 1, drill: TOKEN, a: 2 })).toEqual(["b", "a"]);
    expect(withoutOpaque(NESTED)).toEqual({
      rows: [{ name: "a", evidence: { cpi: { row_count: 2 } } }],
      walk: { start: { row_count: 0 } },
    });
  });

  it("only that key: a name that contains it is a producer's field", () => {
    expect(visibleKeys({ drill_unavailable: 1, drill_bit: 2, Drill: 3 })).toEqual(["drill_unavailable", "drill_bit", "Drill"]);
  });

  it("a count is a whole number from 0; the label is the same everywhere", () => {
    for (const v of [0, 1, 120000]) expect(readRowCount(v)).toBe(v);
    for (const v of [-1, 1.5, NaN, "3", null, undefined, true]) expect(readRowCount(v)).toBeUndefined();
    expect([keyLabel("row_count"), keyLabel("wbs_1"), rowCountText(0)]).toEqual(["Row count", "wbs_1", "Row count: 0"]);
  });
});

describe("no archetype draws the token", () => {
  const CASES = [...ARCHETYPE_PACKAGES].flatMap(([id, pkg]) =>
    (pkg.fixtures as unknown as Record<string, unknown>[]).map((f, i) => ({ id, pkg, f, name: `${id} ${String(f.name ?? i)}` })),
  );

  it("reaches every packaged archetype", () => {
    expect([...new Set(CASES.map((c) => c.id))].sort()).toEqual([...ARCHETYPE_PACKAGES.keys()].sort());
    expect(ARCHETYPE_PACKAGES.size).toBeGreaterThanOrEqual(12);
  });

  it.each(CASES)("$name", ({ id, pkg, f }) => {
    const body = (f.payload ?? f) as Record<string, unknown>;
    const key = (pkg.row as { payload_key?: string }).payload_key;
    const component = { archetype: id, ...body, ...(key && !Object.hasOwn(body, key) ? { [key]: body } : {}) };
    const seen = { n: 0 };
    const { container } = render(<SemanticInterpreter payload={{ components: [inject(component, "drill", seen) as never] } as never} />);
    expect(seen.n, "nothing was injected").toBeGreaterThan(0);
    expect(container.innerHTML).not.toContain(TOKEN);
  });
});

describe("each surface that prints keys it was never told about", () => {
  const SURFACES: [string, (v: Record<string, unknown>) => React.ReactElement][] = [
    ["StructuredFields", (v) => <StructuredFields fields={v} archetype="X" />],
    ["RawFields", (v) => <RawFields fields={v} />],
    ["OptionValue", (v) => <OptionValue value={v} />],
    ["OptionValue past its depth", (v) => <OptionValue value={v} depth={99} />],
    ["an archetype with no render", (v) => <SemanticInterpreter payload={{ components: [{ archetype: "NOT_A_SHAPE", ...v }] } as never} />],
  ];

  it.each(SURFACES)("%s prints an unknown key and never the token", (_n, draw) => {
    const other = JSON.parse(JSON.stringify(NESTED).split('"drill"').join('"dril"')) as Record<string, unknown>;
    expect(render(draw(other)).container.textContent).toContain(TOKEN);
    cleanup();
    const { container } = render(draw(NESTED));
    expect(container.innerHTML).not.toContain(TOKEN);
    // The panel that opens the rows is the one place the word may stand; its own seal is DrillPanel.test.
    container.querySelector("[data-drill-panel]")?.remove();
    expect(container.innerHTML).not.toContain("drill");
  });

  it.each(SURFACES.filter(([n]) => !n.includes("depth")))("%s labels the count", (_n, draw) => {
    const { container } = render(draw({ row_count: 7, wbs_1: "x" }));
    expect(container.textContent).toContain("Row count");
    expect(container.textContent).not.toContain("row_count");
    expect(container.textContent).toContain("wbs_1");
  });

  it("the saved payload has every other leaf and no token", () => {
    const cells = flattenPayload(NESTED);
    expect(cells.map((c) => c.path)).toEqual(["rows[0].name", "rows[0].evidence.cpi.row_count", "walk.start.row_count"]);
  });

  it("a chart plots neither key", () => {
    const drawn = (row: object) => ({ ...normalizeChartData([row as never], "BAR"), data: undefined });
    expect(drawn({ row_count: 9, drill: 5, name: "a", value: 1 })).toEqual(drawn({ name: "a", value: 1 }));
    expect(drawn({ drill: TOKEN, name: "a", value: 1 })).toEqual(drawn({ name: "a", value: 1 }));
    expect(normalizeChartData([{ name: "a", row_count: 9, drill: 5 }], "BAR").kind).toBe("empty");
  });

  it("a declared column is not a way in, and an unstated match is not a no", () => {
    const { container } = render(
      <InstancesByPropertyView
        payload={
          {
            title: "t",
            columns: [{ key: "a", label: "A" }, { key: "drill", label: "Drill" }, { key: "meets", label: "Meets" }],
            rows: [{ a: "x", drill: TOKEN, meets: null }, { a: "y", drill: TOKEN, meets: false }],
          } as never
        }
      />,
    );
    expect([...container.querySelectorAll("th")].map((t) => t.textContent)).toEqual(["A", "Meets"]);
    expect(container.innerHTML).not.toContain(TOKEN);
    const meets = [...container.querySelectorAll("tbody tr")].map((r) => r.querySelectorAll("td")[1].textContent);
    expect(meets[0]).not.toMatch(/false|no\b/i);
    expect(meets[1]).toContain("false");
  });
});

describe("the count, where an amount is drawn", () => {
  const ROW = { entity_id: "A", entity_name: "Labour", contribution: 10, share_of_total: 1, favourable: true };
  const rankRow = (over: Record<string, unknown>) =>
    render(<ContributionRanking {...({ rows: [{ ...ROW, ...over }], value_unit: "USD" } as unknown as React.ComponentProps<typeof ContributionRanking>)} />).container;

  it("a ranked row shows it, 0 included, and the token is neither counted nor listed", () => {
    for (const n of [0, 12]) {
      const c = rankRow({ row_count: n, drill: TOKEN });
      expect(c.textContent).toContain(`Row count: ${n}`);
      for (const b of c.querySelectorAll("button")) fireEvent.click(b);
      expect(document.body.innerHTML).not.toContain(TOKEN);
      expect(document.body.textContent).not.toContain("row_count");
      cleanup();
    }
  });

  it("an object-valued token is not a field this card could not draw", () => {
    const plainMarkup = rankRow({}).innerHTML;
    cleanup();
    expect(rankRow({ drill: { v: TOKEN } }).innerHTML).toBe(plainMarkup);
  });

  it("a ranked row's malformed count stays a field that arrived", () => {
    const c = rankRow({ row_count: "3" });
    expect(c.textContent).not.toContain("Row count:");
    expect(c.querySelector("[data-extra-count]")?.getAttribute("data-extra-count")).toBe("1");
  });

  it("a flow edge's hover shows it; a malformed one is no count and refuses nothing", () => {
    const hover = (row_count: unknown) => {
      const rows = cloneRows(plainRows()) as unknown as Record<string, unknown>[];
      Object.assign(rows[1], { row_count, drill: TOKEN });
      const table = readFlowTable(plain(rows as never));
      if (!table.ok) throw new Error(table.detail);
      const counted = [...table.nodes.entries()].find(([, n]) => n.rowCount !== undefined);
      const key = (counted ?? [...table.nodes.entries()][1])[0];
      const c = render(<HoverContent table={table} active payload={[{ payload: { key } }] as never} />).container;
      const text = c.textContent ?? "";
      expect(text.length, "the hover drew nothing").toBeGreaterThan(0);
      expect(c.innerHTML).not.toContain(TOKEN);
      cleanup();
      return text;
    };
    expect(hover(0)).toContain("Row count: 0");
    expect(hover(41)).toContain("Row count: 41");
    for (const bad of [undefined, -1, "3", null]) expect(hover(bad)).not.toContain("Row count");
  });

  it("a walk's two totals and its steps show theirs", () => {
    const p = cloneRows(walk() as never) as unknown as { walk: Record<string, Record<string, unknown>>; rows: Record<string, unknown>[] };
    Object.assign(p.walk.start, { row_count: 0, drill: TOKEN });
    Object.assign(p.walk.end, { row_count: 9, drill: TOKEN });
    Object.assign(p.rows.find((r) => r.level === 1)!, { row_count: 4, drill: TOKEN });
    const { container } = render(<Waterfall {...(p as unknown as React.ComponentProps<typeof Waterfall>)} />);
    const titles = [...container.querySelectorAll("title")].map((t) => /Row count: \d+/.exec(t.textContent ?? "")?.[0]).filter(Boolean);
    expect(titles.sort()).toEqual(["Row count: 0", "Row count: 4", "Row count: 9"]);
    const labels = [...container.querySelectorAll("text")].map((t) => [...t.querySelectorAll("tspan")].map((s) => s.textContent).join(" ")).join(" | ");
    for (const n of [0, 4, 9]) expect(labels).toMatch(new RegExp(`Row count: ${n}\\b`));
    expect(container.innerHTML).not.toContain(TOKEN);
  });

  it("a series point shows its own series' count, never another's", () => {
    const row = { period: "P1", cpi: 0.91, spi: 1, evidence: { cpi: { row_count: 3, drill: TOKEN }, spi: { row_count: 0 } } };
    const bare = (key: string, v: number | null) => pointText(v as never, key, { ...row, evidence: undefined } as never, null as never);
    const at = (key: string, v: number | null, r: object = row) => pointText(v as never, key, r as never, null as never);
    expect(at("cpi", 0.91)).toBe(`${bare("cpi", 0.91)} · Row count: 3`);
    expect(at("spi", 1)).toBe(`${bare("spi", 1)} · Row count: 0`);
    expect(at("eac", 1)).toBe(bare("eac", 1));
    expect(at("__proto__", 1)).toBe(bare("__proto__", 1));
    for (const evidence of [undefined, null, [], "x", { cpi: null }, { cpi: { row_count: -1 } }]) {
      expect(at("cpi", 0.91, { ...row, evidence })).toBe(bare("cpi", 0.91));
    }
    const card = readFileSync(join(process.cwd(), "src/archetypes/multi-series/Card.tsx"), "utf8");
    expect(card).toContain("pointText(v, it?.dataKey, it?.payload, unit)");
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { render } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { PERIOD_SERIES_CONTRACT } from "./PeriodSeries.contract";
import { PeriodSeries } from "./PeriodSeries";

/**
 * SEAL — PERIOD_SERIES shows `value_unit` exactly as declared.
 *
 * Ruling (Chris, 2026-12-06): "A unit is shown exactly as declared. No currency symbol is
 * substituted and no scale is dropped." This card used to format through a private `fmt` that
 * printed "$" on every number whatever the payload said; it now goes through `formatAmount`
 * with the declared unit.
 *
 * The CPI hazard, resolved: Engine F's `fin_performance_indices` emits CPI/SPI, dimensionless
 * ratios, and names its row field `amount_unit` so the projector's `rows[0]` lift cannot promote
 * a currency onto a ratio chart. Cortex shows what the producer declares; a currency declared on
 * a ratio is a producer defect, and the guard stays the producer's `amount_unit` name.
 */
const HERE = __dirname;
const COMPONENT = readFileSync(path.join(HERE, "PeriodSeries.tsx"), "utf8");
const INTERPRETER = readFileSync(path.join(HERE, "../registry/SemanticInterpreter.tsx"), "utf8");

const ROWS = [
  { period: "FY26-Q1", capex: 1_000_000, expense: 500_000, total: 1_500_000, cap: 2_000_000, over_cap: false, overage: null },
  { period: "FY26-Q2", capex: 2_000_000, expense: 700_000, total: 2_700_000, cap: 2_000_000, over_cap: true, overage: 700_000 },
];
const draw = (unit?: string) =>
  render(createElement(PeriodSeries, { rows: ROWS, value_unit: unit })).container.textContent ?? "";

describe("PERIOD_SERIES shows the unit it is declared", () => {
  it("the contract DECLARES value_unit", () => {
    expect(Object.keys(PERIOD_SERIES_CONTRACT.fields)).toContain("value_unit");
  });

  it("the interpreter passes it to the component", () => {
    const start = INTERPRETER.indexOf('case "PERIOD_SERIES":');
    expect(start).toBeGreaterThan(0); // positive control on the slice
    const block = INTERPRETER.slice(start, INTERPRETER.indexOf("case ", start + 10));
    expect(block).toContain("<PeriodSeries");
    expect(block).toContain("value_unit={comp.value_unit}");
  });

  it("the component source holds no $ money template", () => {
    expect(COMPONENT.length).toBeGreaterThan(1000); // positive control
    expect(COMPONENT).not.toContain("`$${");
    expect(COMPONENT).not.toContain('"$"');
  });

  it("a declared USD is printed as USD and never as $", () => {
    const text = draw("USD");
    expect(text).toContain("USD");
    expect(text).not.toContain("$");
  });

  it("no declared unit prints neither $ nor USD", () => {
    const text = draw();
    expect(text).toContain("1.5M"); // positive control: the numbers rendered
    expect(text).not.toContain("$");
    expect(text).not.toContain("USD");
  });

  it("a scaled unit keeps its scale", () => {
    expect(draw("kUSD")).toContain("kUSD");
  });

  // Per cell, by exact text: a container-wide `toContain("USD")` stays green when one column drops
  // the unit, because its neighbours still print it (12-06 mutant: the total cell alone, survived).
  it("every amount cell of the table carries the declared unit", () => {
    const { container } = render(createElement(PeriodSeries, { rows: ROWS, value_unit: "USD" }));
    const cells = [...container.querySelectorAll("tbody tr")].map((tr) =>
      [...tr.querySelectorAll("td")].map((td) => td.textContent),
    );
    expect(cells).toEqual([
      ["FY26-Q1", "1.5M USD", "2M USD", "—"],
      ["FY26-Q2", "2.7M USD", "2M USD", "700K USD"],
    ]);
  });
});

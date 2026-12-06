import { describe, it, expect } from "vitest";
import { formatAmount } from "./formatAmount";

// Ruling (Chris, 2026-12-06): "A unit is shown exactly as declared. No currency symbol is
// substituted and no scale is dropped."
describe("formatAmount shows the declared unit verbatim", () => {
  it("USD reads as a suffix, not a $", () => {
    expect(formatAmount(1500000, "USD")).toBe("1.5M USD");
  });
  it("keeps the case as declared", () => {
    expect(formatAmount(2000000, "usd")).toBe("2M usd");
  });
  it("keeps a scaled unit's scale", () => {
    expect(formatAmount(5000, "kUSD")).toBe("5K kUSD");
  });
  it("EUR reads as a suffix", () => {
    expect(formatAmount(1500000, "EUR")).toBe("1.5M EUR");
  });
  it("a noun unit follows the number", () => {
    expect(formatAmount(7, "failures")).toBe("7 failures");
  });
  it("a negative keeps its sign in front", () => {
    expect(formatAmount(-40000, "USD")).toBe("-40K USD");
  });
  it("trims the declared text", () => {
    expect(formatAmount(1500000, " USD ")).toBe("1.5M USD");
  });
  it("an empty unit means magnitude only", () => {
    expect(formatAmount(1500000, "")).toBe("1.5M");
  });
  it("a whitespace-only or absent unit means magnitude only", () => {
    expect(formatAmount(1500000, "   ")).toBe("1.5M");
    expect(formatAmount(1500000, undefined)).toBe("1.5M");
  });
  it("prints a raw value below 1000 with its unit", () => {
    expect(formatAmount(999, "INR")).toBe("999 INR");
  });
  it("no currency code yields a currency symbol", () => {
    for (const code of ["USD", "EUR", "GBP", "JPY"]) {
      for (const v of [500, 2000, 1500000, -1500000, 3e9]) {
        expect(formatAmount(v, code), `${code} ${v}`).not.toMatch(/[$€£¥]/);
      }
    }
  });
  it("echoes blank and non-numeric values", () => {
    expect(formatAmount("", "USD")).toBe("");
    expect(formatAmount("n/a", "USD")).toBe("n/a");
  });
});

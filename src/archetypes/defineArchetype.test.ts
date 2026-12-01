/**
 * ADR-0055 §3's gate, exercised one rule at a time. Each case asserts the throw MESSAGE names the
 * rule it broke — not merely that it threw — because a throw with the wrong reason is as useless
 * here as no throw at all, and the near-side case (a valid package) proves the gate does not fire
 * on everything.
 */
import { describe, it, expect } from "vitest";
import { defineArchetype } from "./defineArchetype";

function validInput() {
  return {
    id: "SOME_ARCHETYPE",
    contract: { archetype: "SOME_ARCHETYPE" },
    Card: () => null,
    row: {
      archetype: "SOME_ARCHETYPE",
      payload_key: "rows",
      passthrough: ["a", "b", "c"],
    },
    reads: ["a", "b"],
    absences: ["data-refused"],
    fixtures: [{ name: "fixture one", declares: ["data-refused"] }],
  };
}

describe("defineArchetype", () => {
  it("the near side: a valid package does not throw, and comes back frozen", () => {
    const pkg = defineArchetype(validInput());
    expect(pkg.id).toBe("SOME_ARCHETYPE");
    expect(Object.isFrozen(pkg)).toBe(true);
  });

  it("refuses an empty id", () => {
    expect(() => defineArchetype({ ...validInput(), id: "" })).toThrow(/id must be non-empty/);
  });

  it("refuses an id that does not match ^[A-Z][A-Z0-9_]*$", () => {
    expect(() => defineArchetype({ ...validInput(), id: "lower_case" })).toThrow(
      /id must be non-empty and match/,
    );
  });

  it("refuses contract.archetype !== id", () => {
    const input = validInput();
    expect(() =>
      defineArchetype({ ...input, contract: { archetype: "SOMETHING_ELSE" } }),
    ).toThrow(/contract\.archetype .* must equal the package id/);
  });

  it("refuses row.archetype !== id", () => {
    const input = validInput();
    expect(() =>
      defineArchetype({ ...input, row: { ...input.row, archetype: "SOMETHING_ELSE" } }),
    ).toThrow(/row\.archetype .* must equal the package id/);
  });

  it("refuses an empty row.payload_key", () => {
    const input = validInput();
    expect(() =>
      defineArchetype({ ...input, row: { ...input.row, payload_key: "" } }),
    ).toThrow(/row\.payload_key must not be empty/);
  });

  it("refuses a reads field that row.passthrough does not declare", () => {
    const input = validInput();
    expect(() =>
      defineArchetype({ ...input, reads: [...input.reads, "bogus_field"] }),
    ).toThrow(/reads field "bogus_field" is not in row\.passthrough/);
  });

  it("refuses empty absences", () => {
    expect(() => defineArchetype({ ...validInput(), absences: [] })).toThrow(
      /absences must not be empty/,
    );
  });

  it("refuses empty absences with no noAbsence — a forgotten field", () => {
    expect(() => defineArchetype({ ...validInput(), absences: [], fixtures: [] })).toThrow(
      /absences must not be empty — declare noAbsence: { reason } if the card has none/,
    );
  });

  it("accepts empty absences WITH a noAbsence reason, and freezes it onto the package", () => {
    const pkg = defineArchetype({
      ...validInput(),
      absences: [],
      noAbsence: { reason: "no data-* flips across 3 fixtures" },
      fixtures: [{ name: "quiet", declares: [] }],
    });
    expect(pkg.noAbsence?.reason).toBe("no data-* flips across 3 fixtures");
    expect(pkg.absences).toEqual([]);
  });

  it("refuses noAbsence alongside a non-empty absences — a contradiction", () => {
    expect(() =>
      defineArchetype({ ...validInput(), noAbsence: { reason: "claims none" } }),
    ).toThrow(/noAbsence contradicts a non-empty absences/);
  });

  it("refuses a blank noAbsence.reason", () => {
    for (const reason of ["", "   "]) {
      expect(() =>
        defineArchetype({ ...validInput(), absences: [], noAbsence: { reason }, fixtures: [] }),
      ).toThrow(/noAbsence.reason must not be empty or whitespace/);
    }
  });

  it("under noAbsence a fixture that declares anything is still outside absences", () => {
    expect(() =>
      defineArchetype({
        ...validInput(),
        absences: [],
        noAbsence: { reason: "none" },
        fixtures: [{ name: "stray", declares: ["data-x"] }],
      }),
    ).toThrow(/fixture "stray" declares "data-x", which is outside absences/);
  });

  it("refuses a fixture declaring an absence outside the package's absences", () => {
    const input = validInput();
    expect(() =>
      defineArchetype({
        ...input,
        fixtures: [{ name: "a stray fixture", declares: ["data-not-in-absences"] }],
      }),
    ).toThrow(/fixture "a stray fixture" declares "data-not-in-absences", which is outside absences/);
  });

  it("refuses a servedClass that is not a class name, and keeps one that is", () => {
    for (const servedClass of ["", "Waterfall", "mesh:", "mesh:waterfall", "mesh:Water fall"]) {
      expect(() => defineArchetype({ ...validInput(), servedClass }), servedClass).toThrow(/servedClass .* is not a class name/);
    }
    expect(defineArchetype({ ...validInput(), servedClass: "mesh:Thing2" }).servedClass).toBe("mesh:Thing2");
    expect("servedClass" in defineArchetype(validInput())).toBe(false);
  });
});

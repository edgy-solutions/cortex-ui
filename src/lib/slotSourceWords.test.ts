import { describe, it, expect } from "vitest";
import { slotSourceWords, boundSlotSource } from "./slotSourceWords";

describe("slotSourceWords", () => {
  it.each([
    ["picked", "you picked it"],
    ["spoken", "you answered when asked"],
    ["filled", "read from your question"],
    ["supplied", "sent with the request"],
  ])("known source %s reads %s", (raw, text) => {
    expect(slotSourceWords(raw)).toEqual({ text, known: true });
  });

  it("an unknown string is returned verbatim and flagged unknown", () => {
    expect(slotSourceWords("canvas")).toEqual({ text: "canvas", known: false });
    expect(slotSourceWords("zz-new-source")).toEqual({ text: "zz-new-source", known: false });
  });

  it("an inherited object key is not a known source", () => {
    expect(slotSourceWords("constructor")).toEqual({ text: "constructor", known: false });
  });

  it("a non-string is absent (null)", () => {
    expect(slotSourceWords(3)).toBeNull();
    expect(slotSourceWords({ source: "picked" })).toBeNull();
    expect(slotSourceWords(true)).toBeNull();
  });

  it("absent is null", () => {
    expect(slotSourceWords(undefined)).toBeNull();
    expect(slotSourceWords(null)).toBeNull();
    expect(slotSourceWords("")).toBeNull();
  });
});

describe("boundSlotSource", () => {
  it("reads the source, and is undefined for every malformed shape", () => {
    expect(boundSlotSource({ bound_slot_sources: { a: { value: 1, source: "picked" } } }, "a")).toBe("picked");
    expect(boundSlotSource(undefined, "a")).toBeUndefined();
    expect(boundSlotSource({}, "a")).toBeUndefined();
    expect(boundSlotSource({ bound_slot_sources: "x" }, "a")).toBeUndefined();
    expect(boundSlotSource({ bound_slot_sources: {} }, "a")).toBeUndefined();
    expect(boundSlotSource({ bound_slot_sources: { a: "picked" } }, "a")).toBeUndefined();
  });
});

import { rowSource } from "./slotSourceWords";

describe("rowSource and the default word", () => {
  it("default is a known source", () => {
    expect(slotSourceWords("default")).toEqual({ text: "default", known: true });
  });
  it("the setting wins, even when its source is empty or missing", () => {
    const ri = { bound_slot_sources: { a: { source: "spoken" } } };
    expect(rowSource(ri, { slot: "a", setting: { source: "picked" } })).toBe("picked");
    expect(rowSource(ri, { slot: "a", setting: { source: "" } })).toBe("");
    expect(rowSource(ri, { slot: "a", setting: {} })).toBeUndefined();
  });
  it("without a setting it reads bound_slot_sources", () => {
    const ri = { bound_slot_sources: { a: { source: "spoken" } } };
    expect(rowSource(ri, { slot: "a" })).toBe("spoken");
    expect(rowSource(ri, { slot: "b" })).toBeUndefined();
  });
});

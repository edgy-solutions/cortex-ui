/**
 * THE HUD WRAPS AT WORD BOUNDARIES; A URL BREAKS ONLY AFTER A SLASH OR A DOT (2026-12-11).
 *
 * Each case lists every piece, so a break that went missing and a break that crept in are both
 * reds — a "contains a break after X" check would pass either way.
 */
import { describe, it, expect } from "vitest";
import { urlBreakPieces } from "./urlBreaks";

const CASES: Array<[string, string, string[]]> = [
  ["a URL breaks after each slash and dot, never inside `//`, and after it",
    "https://data.lindqvist.example/sets/q3.json",
    ["https://", "data.", "lindqvist.", "example/", "sets/", "q3.", "json"]],
  ["words with dots are words: no break in 3.14, e.g. or v1.2",
    "about 3.14 e.g. v1.2 holds",
    ["about 3.14 e.g. v1.2 holds"]],
  ["only the URL token in a sentence gets breaks",
    "see s3://bucket/key.csv today",
    ["see s3://", "bucket/", "key.", "csv today"]],
  ["a urn breaks at its dots and slashes, not its colons",
    "urn:lindqvist:set.one/part",
    ["urn:lindqvist:set.", "one/", "part"]],
  ["an absolute path; a run like `/../` breaks once, after its last separator",
    "/a/../b",
    ["/", "a/../", "b"]],
  ["a trailing dot ends the URL, no break after it",
    "https://lindqvist.example.",
    ["https://", "lindqvist.", "example."]],
  ["no URL, no spaces: one piece, unbroken (the mid-word break this replaces)",
    "spread_percent_of_reference",
    ["spread_percent_of_reference"]],
  ["empty text is one empty piece", "", [""]],
];

describe("urlBreakPieces", () => {
  for (const [name, text, pieces] of CASES) {
    it(name, () => {
      expect(urlBreakPieces(text)).toEqual(pieces);
      expect(urlBreakPieces(text).join("")).toBe(text);
    });
  }
});

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Ruling (Chris, 2026-12-06): "A unit is shown exactly as declared. No currency symbol is
 * substituted and no scale is dropped." No source file may build a "$" money template or ask
 * Intl for a currency style.
 */
const SRC = join(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** Source text with line and block comments removed (enough for this census). */
const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
const FORBIDDEN = /`\$\$\{|style:\s*["']currency["']/;

describe("no source file substitutes a currency symbol", () => {
  it("CONTROL: the matcher catches both forms and ignores comments", () => {
    expect(FORBIDDEN.test(stripComments("const a = `$${n}M`;"))).toBe(true);
    expect(FORBIDDEN.test(stripComments('new Intl.NumberFormat("en-US", { style: "currency" })'))).toBe(true);
    expect(FORBIDDEN.test(stripComments("// `$${n}`\n/* style: \"currency\" */\nconst b = 1;"))).toBe(false);
  });

  it("scans the source tree and finds neither form", () => {
    const files = walk(SRC);
    expect(files.length, `the census scanned ${files.length} files`).toBeGreaterThan(100);
    const hits = files
      .filter((f) => FORBIDDEN.test(stripComments(readFileSync(f, "utf8"))))
      .map((f) => relative(SRC, f).split(sep).join("/"));
    expect(hits, `scanned ${files.length} files; offenders: ${hits.join(", ")}`).toEqual([]);
  });
});

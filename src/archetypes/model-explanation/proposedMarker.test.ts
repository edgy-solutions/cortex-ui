/**
 * THE `proposed: true` MARKER IS READ AS TEXT BY THE PRODUCER (Lane 1, 2026-12-11).
 *
 * invincible-agent's projector-path test exempts every cortex contract file whose source matches
 * `^\s*proposed:\s*true\b` (multiline). It reads the same population as its `_cortex_contract_files`:
 * `src/**\/*.contract.ts` UNION `src/archetypes/*\/contract.ts`. A regex over text cannot tell a top-level key
 * from one nested in a field object, so a stray `proposed: true` anywhere in any contract would silently
 * exempt that archetype from the producer's check.
 *
 * So this pins both halves: the files the regex matches are EXACTLY the ones listed here, and each listed
 * contract carries the marker as a real top-level `true`, not only as text.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { MODEL_EXPLANATION_CONTRACT } from "./contract";

const PRODUCER_REGEX = /^\s*proposed:\s*true\b/m;

/** Every file the producer counts as a contract (its `_cortex_contract_files`), repo-relative, posix. */
function contractFiles(): string[] {
  const src = path.join(process.cwd(), "src");
  const all = readdirSync(src, { recursive: true, encoding: "utf8" }).map((p) => p.split(path.sep).join("/"));
  const legacy = all.filter((p) => p.endsWith(".contract.ts"));
  const packages = all.filter((p) => /^archetypes\/[^/]+\/contract\.ts$/.test(p));
  return [...new Set([...legacy, ...packages])].sort().map((p) => `src/${p}`);
}

describe("the proposed marker the producer reads", () => {
  it("the census sees the contract population, not an empty directory", () => {
    const files = contractFiles();
    expect(files.length, "contract files found").toBeGreaterThan(20);
    expect(files).toContain("src/archetypes/model-explanation/contract.ts");
    expect(files).toContain("src/components/mesh/ChartWidget.contract.ts");
  });

  it("the producer's regex matches exactly the contracts marked proposed", () => {
    const matched = contractFiles().filter((f) => PRODUCER_REGEX.test(readFileSync(path.join(process.cwd(), f), "utf8")));
    expect(matched).toEqual(["src/archetypes/model-explanation/contract.ts"]);
  });

  it("the marker is a real top-level true on the exported contract, not only text", () => {
    expect(MODEL_EXPLANATION_CONTRACT.proposed).toBe(true);
  });
});

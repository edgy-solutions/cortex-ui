#!/usr/bin/env node
/**
 * THE HAND-WRITTEN TYPES COUNT CAN ONLY GO DOWN (architect 2026-12-17, via Chris).
 *
 * `src/api/types.ts` is the hand-written wire mirror; `src/api/generated/*` is generated from the
 * producer's OpenAPI. Uses of the hand-written file move onto the generated types a few files per
 * PR. `src/api/handTypes.count.json` holds the committed count of those uses, per imported name, and
 * `src/api/handTypes.ratchet.test.ts` fails unless the tree matches it exactly.
 *
 * That seal alone would let a PR raise the committed number to cover a new use. This script closes
 * that: it compares the committed count at HEAD with the committed count at the BASE of the change
 * (the PR's base, or the previous master on a push), and fails if the total or any single name went
 * up, or if a name the base did not have appears. Run in CI as `node scripts/check-hand-types-ratchet.mjs <BASE_SHA>`.
 */
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const COUNT_FILE = "src/api/handTypes.count.json";

/**
 * Every way HEAD can be worse than BASE, as readable lines. Empty means the ratchet holds.
 * @param {{ total: number, byName: Record<string, number> }} base
 * @param {{ total: number, byName: Record<string, number> }} head
 */
export function compare(base, head) {
  const problems = [];
  if (head.total > base.total) problems.push(`total went UP: ${base.total} -> ${head.total}`);
  for (const [name, n] of Object.entries(head.byName)) {
    if (!(name in base.byName)) problems.push(`${name}: a name the base did not import from types.ts (${n} use(s))`);
    else if (n > base.byName[name]) problems.push(`${name} went UP: ${base.byName[name]} -> ${n}`);
  }
  const sum = Object.values(head.byName).reduce((a, b) => a + b, 0);
  if (sum !== head.total) problems.push(`HEAD's total ${head.total} is not the sum of its names (${sum})`);
  return problems;
}

function main() {
  const baseSha = process.argv[2] ?? "";
  if (!/^[0-9a-f]{40}$/.test(baseSha) || /^0+$/.test(baseSha)) {
    console.error(`✗ hand-types ratchet: no usable base sha (${JSON.stringify(baseSha)}); cannot tell whether the count went up.`);
    process.exit(1);
  }
  const head = JSON.parse(fs.readFileSync(COUNT_FILE, "utf8"));
  const git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const gitOk = (args) => { try { git(args); return true; } catch { return false; } };
  // Fetch only when the base is not already here (a local run, or a checkout that has it).
  if (!gitOk(["cat-file", "-e", `${baseSha}^{commit}`])) {
    try { git(["fetch", "--no-tags", "--depth=1", "origin", baseSha]); } catch (e) {
      console.error(`✗ hand-types ratchet: could not fetch base ${baseSha.slice(0, 8)}: ${String(e.stderr ?? e.message).trim()}`);
      process.exit(1);
    }
  }
  // Only ONE thing may read as "the base has no count": the base COMMIT is present and its TREE has no
  // such path. Any other failure (a missing commit, an unreadable object) fails loudly, so it can never
  // pass as the change that introduces the count (gov on #79, 2026-12-18).
  if (!gitOk(["cat-file", "-e", `${baseSha}^{commit}`])) {
    console.error(`✗ hand-types ratchet: base commit ${baseSha.slice(0, 8)} is not in this checkout; cannot tell whether the count went up.`);
    process.exit(1);
  }
  if (!gitOk(["cat-file", "-e", `${baseSha}:${COUNT_FILE}`])) {
    // The one legitimate absence: the change that introduces the count. Anything after it has a base.
    console.log(`hand-types ratchet: ${COUNT_FILE} is absent at base ${baseSha.slice(0, 8)}; this change introduces it at ${head.total}.`);
    return;
  }
  const base = JSON.parse(git(["show", `${baseSha}:${COUNT_FILE}`]));
  const problems = compare(base, head);
  console.log(`hand-types ratchet: base ${baseSha.slice(0, 8)} ${base.total} -> HEAD ${head.total}`);
  if (problems.length) {
    console.error(`✗ the hand-written types count may only go down:\n  ${problems.join("\n  ")}`);
    console.error(`Import the type from src/api/generated/* instead of src/api/types.ts.`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

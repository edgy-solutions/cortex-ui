/**
 * The regular (`unit`) project must not walk the whole tree.
 *
 * Architect, 12-16, after the census in #73 and #74: "Build the guard test (the regular group
 * fails if a test walks the whole tree)". A whole-tree walk in `unit` runs inside the 5 s
 * default, alongside every other file, and its cost grows with the repo. That is the shape that
 * timed out on 10-17, 10-25 and 12-15. The census moved all eleven walkers to `source-scans`.
 * This guard keeps a twelfth from arriving unnoticed.
 *
 * THE RULE IS A SAFE SET, NOT A LIST OF WALKER FORMS. A list of the forbidden spellings is
 * total only over those spellings. Every file the unit project can run (every `.ts`/`.tsx`
 * under `src/` that `SOURCE_SCANS` does not take) may touch the filesystem only through:
 *
 *   - `readFileSync`, `existsSync`, `writeFileSync`: one named path each, no listing;
 *   - `readdirSync(dir)` with EXACTLY one argument, so no `recursive` and no `withFileTypes`,
 *     called directly and never passed around as a value, inside no function that calls
 *     itself;
 *   - `import.meta.glob` over literal patterns one level deep (no `**`), which vite expands at
 *     transform time: one directory, as the config defines it;
 *   - the built-in modules the unit project uses today: `fs`, `path`, `url`, `os`, `crypto`,
 *     `assert`, `vm` and `child_process`.
 *
 * Anything else is refused by default: `statSync`, `fs/promises`, `opendirSync`, `globSync`, a
 * listing member nobody has thought of yet, the `fs` namespace handed around whole,
 * `import.meta.glob` beyond one level, and an unlisted built-in. A file that needs one of these
 * is either a walker, so it belongs in `SOURCE_SCANS`, or it is a reason to widen this set,
 * which gets argued in review.
 *
 * The census that fixed the safe set (12-16, by AST):
 *   - the unit files used `readFileSync` (126), `existsSync` (24), `readdirSync` (13) and
 *     `writeFileSync` (1);
 *   - `statSync` appeared only in source-scans;
 *   - no non-test file under `src/` imports `fs` or `child_process`;
 *   - there are no setup files;
 *   - no declared dependency is a directory-listing package.
 *
 * WHAT THIS DOES NOT SEE, stated so that nobody reads more into it:
 *   - It does not read what a spawned program does. Four unit files use `child_process`: three
 *     run `git -C <sibling repo>` and one probes a shell. A `git ls-files` over this repo would
 *     pass.
 *   - A loop (not a self-call) that feeds `readdirSync(dir)` its own output and tells files from
 *     directories with try/catch would pass.
 *   - Neither does a listing package imported from `node_modules`. None is declared today.
 */
import { readFileSync, readdirSync } from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const SELF = "src/lib/noWholeTreeWalkInUnit.test.ts";

const FS_MODULES = new Set(["fs", "node:fs"]);
const SAFE_FS = new Set(["readFileSync", "existsSync", "writeFileSync", "readdirSync"]);
const SAFE_BUILTINS = new Set(["fs", "path", "url", "os", "crypto", "assert", "vm", "child_process"]);
const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const bare = (spec: string) => spec.replace(/^node:/, "");

/** Skip the wrappers around an expression: a cast, `(require("node:fs") as T).x`, or an await,
 *  `const { readFileSync } = await import("node:fs")`. */
function outer(n: ts.Node): ts.Node {
  let p = n.parent;
  const wrapper = (x: ts.Node) =>
    ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x) ||
    ts.isTypeAssertionExpression(x) || ts.isSatisfiesExpression(x) || ts.isAwaitExpression(x);
  while (p && wrapper(p)) {
    n = p;
    p = n.parent;
  }
  return n;
}

/** The module a call loads, if it is `require("x")` or `import("x")` with a literal. */
function loadedModule(n: ts.Node): string | undefined {
  if (!ts.isCallExpression(n) || n.arguments.length !== 1 || !ts.isStringLiteralLike(n.arguments[0])) return undefined;
  const isRequire = ts.isIdentifier(n.expression) && n.expression.text === "require";
  const isImport = n.expression.kind === ts.SyntaxKind.ImportKeyword;
  return isRequire || isImport ? n.arguments[0].text : undefined;
}

/** Every reason this source could walk the tree. Empty means the unit project may run it. */
function walkFindings(text: string, fileName = "x.ts"): string[] {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const at = (n: ts.Node) => `:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
  const namespaces = new Set<string>(); // local names bound to the whole fs module
  const readdirs = new Set<string>(); // local names bound to readdirSync

  const member = (name: string, n: ts.Node) => {
    if (!SAFE_FS.has(name)) out.push(`fs member outside the safe set: ${name}${at(n)}`);
  };

  // Pass 1: bindings and module loads.
  const bind = (n: ts.Node): void => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const spec = n.moduleSpecifier.text;
      if (BUILTINS.has(spec) && !SAFE_BUILTINS.has(bare(spec))) out.push(`built-in outside the safe set: ${spec}${at(n)}`);
      if (FS_MODULES.has(spec)) {
        if (ts.isExportDeclaration(n)) out.push(`fs re-exported${at(n)}`);
        else if (!n.importClause?.isTypeOnly) {
          const clause = n.importClause;
          if (clause?.name) namespaces.add(clause.name.text);
          const nb = clause?.namedBindings;
          if (nb && ts.isNamespaceImport(nb)) namespaces.add(nb.name.text);
          if (nb && ts.isNamedImports(nb))
            for (const e of nb.elements) {
              if (e.isTypeOnly) continue;
              const name = (e.propertyName ?? e.name).text;
              member(name, e);
              if (name === "readdirSync") readdirs.add(e.name.text);
            }
        }
      }
    }
    const spec = loadedModule(n);
    if (spec !== undefined) {
      if (BUILTINS.has(spec) && !SAFE_BUILTINS.has(bare(spec))) out.push(`built-in outside the safe set: ${spec}${at(n)}`);
      if (FS_MODULES.has(spec)) {
        const o = outer(n);
        const p = o.parent;
        if (ts.isPropertyAccessExpression(p) && p.expression === o) {
          member(p.name.text, p);
          if (p.name.text === "readdirSync") checkCall(p);
        } else if (ts.isVariableDeclaration(p) && p.initializer === o && ts.isIdentifier(p.name)) {
          namespaces.add(p.name.text);
        } else if (ts.isVariableDeclaration(p) && p.initializer === o && ts.isObjectBindingPattern(p.name)) {
          for (const e of p.name.elements) {
            const key = e.propertyName ?? e.name;
            if (!ts.isIdentifier(key) || !ts.isIdentifier(e.name) || e.dotDotDotToken) {
              out.push(`fs destructured in a form this guard cannot read${at(e)}`);
              continue;
            }
            member(key.text, e);
            if (key.text === "readdirSync") readdirs.add(e.name.text);
          }
        } else {
          out.push(`fs module used whole${at(n)}`);
        }
      }
    }
    if (ts.isPropertyAccessExpression(n) && ts.isMetaProperty(n.expression) && n.expression.keywordToken === ts.SyntaxKind.ImportKeyword && /^glob/.test(n.name.text)) {
      // vite expands the glob at transform time. One level (`./*/index.ts`) is one directory, as
      // the config defines it. `**`, or a pattern this guard cannot read as a literal, is refused.
      const call = n.parent;
      const arg = ts.isCallExpression(call) && call.expression === n ? call.arguments[0] : undefined;
      const pats = !arg ? undefined : ts.isStringLiteralLike(arg) ? [arg] : ts.isArrayLiteralExpression(arg) ? [...arg.elements] : undefined;
      const oneLevel =
        !!pats && pats.length > 0 && pats.every((p) => ts.isStringLiteralLike(p) && !p.text.includes("**"));
      if (!oneLevel) out.push(`import.meta.${n.name.text} beyond one level${at(n)}`);
    }
    ts.forEachChild(n, bind);
  };

  /** `callee` must be the callee of a call with exactly one plain argument. */
  function checkCall(callee: ts.Node) {
    const o = outer(callee);
    const call = o.parent;
    if (!ts.isCallExpression(call) || call.expression !== o) {
      out.push(`readdirSync used as a value${at(callee)}`);
      return;
    }
    if (call.arguments.length !== 1 || ts.isSpreadElement(call.arguments[0])) {
      out.push(`readdirSync with options (recursive or withFileTypes)${at(call)}`);
    }
    // a function that lists a directory and calls itself is a walker, whatever it lists
    for (let f: ts.Node | undefined = call.parent; f; f = f.parent) {
      if (!ts.isFunctionLike(f)) continue;
      const name =
        (ts.isFunctionDeclaration(f) || ts.isFunctionExpression(f)) && f.name
          ? f.name.text
          : ts.isVariableDeclaration(f.parent) && ts.isIdentifier(f.parent.name)
            ? f.parent.name.text
            : undefined;
      if (name && selfCalls(f, name)) out.push(`recursive walker ${name}()${at(call)}`);
    }
  }

  const selfCalls = (f: ts.Node, name: string): boolean => {
    let hit = false;
    const v = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) hit = true;
      if (!hit) ts.forEachChild(n, v);
    };
    ts.forEachChild(f, v);
    return hit;
  };

  /** True when this identifier is a NAME being declared or a member name, not a reference. */
  const declaresOrNames = (id: ts.Identifier): boolean => {
    const p = id.parent;
    return (
      (ts.isPropertyAccessExpression(p) && p.name === id) ||
      (ts.isVariableDeclaration(p) && p.name === id) ||
      (ts.isBindingElement(p) && (p.name === id || p.propertyName === id)) ||
      ts.isImportClause(p) ||
      ts.isNamespaceImport(p) ||
      ts.isImportSpecifier(p) ||
      (ts.isPropertyAssignment(p) && p.name === id) ||
      ts.isTypeQueryNode(p) ||
      ts.isQualifiedName(p)
    );
  };

  // Pass 2: every reference to an fs binding.
  const refs = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && !declaresOrNames(n)) {
      if (namespaces.has(n.text)) {
        const o = outer(n);
        const p = o.parent;
        if (ts.isPropertyAccessExpression(p) && p.expression === o) {
          member(p.name.text, p);
          if (p.name.text === "readdirSync") checkCall(p);
        } else {
          out.push(`fs namespace used whole: ${n.text}${at(n)}`);
        }
      }
      if (readdirs.has(n.text)) checkCall(n);
    }
    ts.forEachChild(n, refs);
  };

  bind(sf);
  refs(sf);
  return out;
}

/** SOURCE_SCANS as vitest.config.ts declares it: an array of literals, or this guard refuses. */
function readSourceScans(): { scans: string[]; unitExcludesScans: boolean; unitIncludesUnderSrc: boolean } {
  const text = readFileSync(path.join(ROOT, "vitest.config.ts"), "utf8");
  const sf = ts.createSourceFile("vitest.config.ts", text, ts.ScriptTarget.Latest, true);
  let scans: string[] | undefined;
  let unitExcludesScans = false;
  let unitIncludesUnderSrc = false;
  const v = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === "SOURCE_SCANS") {
      if (!n.initializer || !ts.isArrayLiteralExpression(n.initializer) || !n.initializer.elements.every(ts.isStringLiteral)) {
        throw new Error("SOURCE_SCANS is no longer an array of string literals; this guard cannot read it");
      }
      scans = n.initializer.elements.map((e) => (e as ts.StringLiteral).text);
    }
    if (ts.isObjectLiteralExpression(n)) {
      const prop = (k: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === k);
      const name = prop("name")?.initializer;
      if (name && ts.isStringLiteral(name) && name.text === "unit") {
        const ex = prop("exclude")?.initializer;
        unitExcludesScans = !!ex && ts.isIdentifier(ex) && ex.text === "SOURCE_SCANS";
        const inc = prop("include")?.initializer;
        unitIncludesUnderSrc =
          !!inc && ts.isArrayLiteralExpression(inc) && inc.elements.length > 0 && inc.elements.every((e) => ts.isStringLiteral(e) && e.text.startsWith("src/"));
      }
    }
    ts.forEachChild(n, v);
  };
  v(sf);
  if (!scans) throw new Error("vitest.config.ts declares no SOURCE_SCANS");
  return { scans, unitExcludesScans, unitIncludesUnderSrc };
}

const CONFIG = readSourceScans();
const SCANS = new Set(CONFIG.scans);
const ALL = readdirSync(path.join(ROOT, "src"), { recursive: true })
  .map((f) => `src/${String(f).split(path.sep).join("/")}`)
  .filter((f) => /\.tsx?$/.test(f))
  .sort();
const UNIT_REACH = ALL.filter((f) => !SCANS.has(f));
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");

/** The census of 12-15/12-16: every walker #73 and #74 moved. Each must still be refused. */
const CENSUS_WALKERS = [
  "src/auth/noAuthReads.test.ts",
  "src/lib/noCurrencySymbol.census.test.ts",
  "src/lib/noScrollIntoView.census.test.ts",
  "src/archetypes/model-explanation/proposedMarker.test.ts",
  "src/components/ApprovalTask/caseFailedNotice.test.tsx",
  "src/components/ApprovalTask/queueStaleNotice.test.tsx",
  "src/components/drill/DrillPanel.test.tsx",
  "src/lib/documents.test.tsx",
  "src/lib/noSessionsReads.test.ts",
  "src/lib/queueReadCensus.test.ts",
  "src/registry/frontendCapabilities.componentCensus.test.ts",
];

describe("the unit project walks no whole tree", () => {
  it("reads the population the unit project actually runs", () => {
    // If the unit project stops excluding SOURCE_SCANS, or reaches outside src/, the
    // population below is not the one vitest runs, and a green here means nothing.
    expect(CONFIG.unitExcludesScans).toBe(true);
    expect(CONFIG.unitIncludesUnderSrc).toBe(true);
    expect(SCANS.has(SELF)).toBe(true); // this file walks src/ itself
    expect(CONFIG.scans.filter((f) => !ALL.includes(f))).toEqual([]); // no stale entry
    const unitTests = UNIT_REACH.filter((f) => /\.test\.tsx?$/.test(f));
    expect(unitTests.length).toBeGreaterThanOrEqual(380); // 391 on 12-16
  });

  it("no file the unit project can run lists directories outside the safe set", () => {
    const bad = UNIT_REACH.flatMap((f) => walkFindings(read(f), f).map((r) => `${f} — ${r}`));
    // Fix: if the file walks the tree, add it to SOURCE_SCANS in vitest.config.ts; if it
    // needs one directory, call readdirSync(dir) with one argument.
    expect(bad).toEqual([]);
  });

  it("refuses every walker the census moved (the guard can see the real forms)", () => {
    const missed = CENSUS_WALKERS.filter((f) => walkFindings(read(f), f).length === 0);
    expect(missed).toEqual([]);
  });
});

describe("walkFindings, one arm per rule", () => {
  // The fourth column is the file name, for an arm that needs the .tsx parse (rev-a's G12). The rows marked
  // G5, G7 and G12 here, and G6 and G10 in `accepted`, close rev-a's survivors on #75 at 1c8f9aad.
  const refused: Array<[string, string, string, string?]> = [
    ["recursive option", `import { readdirSync } from "node:fs"; readdirSync("src", { recursive: true });`, "readdirSync with options"],
    ["withFileTypes", `import { readdirSync } from "fs"; readdirSync(d, { withFileTypes: true });`, "readdirSync with options"],
    ["spread arguments", `import { readdirSync } from "node:fs"; readdirSync(...a);`, "readdirSync with options"],
    ["aliased readdirSync", `import { readdirSync as ls } from "node:fs"; ls("src", { recursive: true });`, "readdirSync with options"],
    ["readdirSync as a value", `import { readdirSync } from "node:fs"; dirs.map(readdirSync);`, "readdirSync used as a value"],
    ["statSync", `import { statSync } from "node:fs"; statSync(p);`, "fs member outside the safe set: statSync"],
    ["an unknown member", `import { opendirSync } from "node:fs"; opendirSync(p);`, "fs member outside the safe set: opendirSync"],
    ["namespace member", `import fs from "node:fs"; fs.globSync("**/*.ts");`, "fs member outside the safe set: globSync"],
    ["namespace readdirSync with options", `import * as fs from "node:fs"; fs.readdirSync(d, { recursive: true });`, "readdirSync with options"],
    ["namespace handed around", `import fs from "node:fs"; walk(fs);`, "fs namespace used whole: fs"],
    ["namespace element access", `import fs from "node:fs"; fs["readdirSync"](d);`, "fs namespace used whole: fs"],
    ["require member", `(require("node:fs") as typeof import("node:fs")).readdirSync(d, { recursive: true });`, "readdirSync with options"],
    ["require binding", `const fs = require("fs"); fs.statSync(p);`, "fs member outside the safe set: statSync"],
    ["require destructured", `const { lstatSync } = require("node:fs");`, "fs member outside the safe set: lstatSync"],
    // G7: a rest element binds the whole module, and nothing tracks `rest` after it.
    ["require destructured with a rest element", `const { ...rest } = require("node:fs"); rest.opendirSync(d);`, "fs destructured in a form this guard cannot read"],
    // G5: a re-export hands the module's members on unchecked.
    ["fs re-exported", `export * from "node:fs";`, "fs re-exported"],
    // G12: parsed as TS, the backtick in the JSX text opens a template literal that swallows the rest
    // of the file, so `walk(fs)` is never seen. Only the .tsx parse finds it.
    [
      "a .tsx file: a backtick in JSX text does not hide a later use",
      `import fs from "node:fs";\nconst B = () => <p>press the \` key</p>;\nwalk(fs);`,
      "fs namespace used whole: fs",
      "x.tsx",
    ],
    ["dynamic import handed around", `walk(await import("node:fs"));`, "fs module used whole"],
    ["dynamic import member", `const { opendirSync } = await import("node:fs");`, "fs member outside the safe set: opendirSync"],
    ["dynamic import namespace", `const fs = await import("node:fs"); fs.readdirSync(d, { recursive: true });`, "readdirSync with options"],
    ["fs/promises", `import { readdir } from "node:fs/promises";`, "built-in outside the safe set: node:fs/promises"],
    ["unlisted built-in", `import { Worker } from "node:worker_threads";`, "built-in outside the safe set: node:worker_threads"],
    ["import.meta.glob over **", `const m = import.meta.glob("/src/**/*.ts");`, "import.meta.glob beyond one level"],
    ["import.meta.glob, one of several patterns over **", `const m = import.meta.glob(["./*.ts", "../**/x.ts"]);`, "import.meta.glob beyond one level"],
    ["import.meta.glob, a pattern it cannot read", `const m = import.meta.glob(PATTERN);`, "import.meta.glob beyond one level"],
    [
      "self-calling walker, one argument",
      `import { readdirSync, existsSync } from "node:fs";
       function walk(d: string): string[] { return readdirSync(d).flatMap((e) => existsSync(d + "/" + e + "/.") ? walk(d + "/" + e) : [e]); }`,
      "recursive walker walk()",
    ],
    [
      "self-calling arrow walker",
      `import { readdirSync } from "node:fs";
       const walk = (d: string): string[] => readdirSync(d).flatMap((e) => (e.includes(".") ? [e] : walk(d + "/" + e)));`,
      "recursive walker walk()",
    ],
  ];
  for (const [label, src, reason, fileName] of refused) {
    it(`refuses ${label}`, () => {
      const found = walkFindings(src, fileName);
      expect(found.some((r) => r.startsWith(reason)), found.join(" | ") || "(no finding)").toBe(true);
    });
  }

  const accepted: Array<[string, string]> = [
    ["one directory, one argument", `import { readdirSync, readFileSync } from "node:fs"; const fs2 = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => readFileSync(f, "utf8"));`],
    ["namespace readFileSync through a require cast", `const src = (require("node:fs") as typeof import("node:fs")).readFileSync(p, "utf8");`],
    ["namespace existsSync", `import fs from "node:fs"; if (fs.existsSync(p)) fs.writeFileSync(p, "x");`],
    ["a type-only fs import", `import type { Dirent } from "node:fs"; let d: Dirent;`],
    // G6: element-level `type`, not clause-level, so it takes the per-element branch.
    ["an element-level type import beside a value import", `import { type Dirent, readFileSync } from "node:fs"; let d: Dirent; readFileSync(p, "utf8");`],
    // G10: a type query on the namespace is not a use of it.
    ["typeof the fs namespace", `import fs from "node:fs"; type F = typeof fs;`],
    ["the word recursive in a comment or string", `// a recursive RECORDING PROXY\nconst WRAP = { recursive: true };`],
    ["a dynamic import of one member", `const { readFileSync } = await import("node:fs"); readFileSync(p, "utf8");`],
    ["import.meta.glob one level deep (the archetype registry)", `const modules = import.meta.glob("./*/index.ts", { eager: true });`],
    ["the safe built-ins", `import path from "node:path"; import { execFileSync } from "node:child_process"; import os from "os";`],
  ];
  for (const [label, src] of accepted) {
    it(`accepts ${label}`, () => {
      expect(walkFindings(src)).toEqual([]);
    });
  }
});

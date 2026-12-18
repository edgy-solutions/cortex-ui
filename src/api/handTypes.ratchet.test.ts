/**
 * SEAL (architect 2026-12-17, via Chris): uses of the HAND-WRITTEN wire types move onto the GENERATED
 * ones a few files per PR, and the count of what is left can only go down.
 *
 * `src/api/types.ts` is written by hand; `src/api/generated/*` is generated from the producer's
 * OpenAPI (`npm run gen:api`). A use is one (file, imported name) pair: `import type { A, B } from
 * "@/api/types"` is two. The committed count is `handTypes.count.json`, per name, and this seal fails
 * unless the tree matches it EXACTLY:
 *  - more uses than committed: a new use of the hand-written file. Import from src/api/generated/*.
 *  - fewer: a use moved. Lower the committed count in the same PR, so the next PR cannot spend it.
 * `scripts/check-hand-types-ratchet.mjs` runs in CI and fails if the committed count itself went up
 * against the change's base, so the number cannot be raised to cover a new use either.
 *
 * Every reach of the module is counted or refused: named imports and re-exports by name, an inline
 * `import("@/api/types").X` by its leftmost name. A form that names nothing (namespace, default,
 * side-effect, `export *`, a dynamic `import()` call) is refused, because the count could not see
 * what it uses. The file is parsed with the TypeScript compiler, so a comment or a string that
 * mentions the path is not a use. Each specifier is resolved by the compiler's own module resolution
 * against tsconfig.json, so every spelling tsc accepts for the file counts, and another module named
 * `types` does not.
 *
 * LIMIT, per-file by construction: a file that re-exports a hand-written name (today
 * `SemanticInterpreter.tsx` re-exports `SemanticUIContainer`) counts once, and a consumer that imports
 * the name through that file is not counted. Move such a re-export's consumers with it.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { compare } from "../../scripts/check-hand-types-ratchet.mjs";
import committed from "./handTypes.count.json";

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
type Census = { uses: { file: string; name: string }[]; refused: { file: string; form: string }[] };

// A specifier is a use when THE COMPILER resolves it to src/api/types.ts, whatever its spelling: the
// `@/` alias, a relative path, the bare `src/api/types` that `baseUrl: "."` allows, a `.js`/`.ts`
// extension that bundler resolution maps onto the .ts file. gov found the last two passing tsc while
// a spelling-based census missed them (#79, 2026-12-18), so the census asks the resolver tsc uses,
// with the options parsed from the same tsconfig.json.
const TSCONFIG = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), ts.sys.readFile);
const PARSED = ts.parseJsonConfigFileContent(TSCONFIG.config, ts.sys, ROOT);
const OPTIONS = PARSED.options;
const canon = (p: string) => {
  const s = path.resolve(p).replace(/\\/g, "/");
  return ts.sys.useCaseSensitiveFileNames ? s : s.toLowerCase();
};
const TARGET_FILE = path.join(SRC, "api", "types.ts");
const TARGET = canon(TARGET_FILE);
const CACHE = ts.createModuleResolutionCache(ROOT, (f) => (ts.sys.useCaseSensitiveFileNames ? f : f.toLowerCase()), OPTIONS);

/** True when the compiler resolves `spec`, written in repo-relative `file`, to src/api/types.ts. */
const resolvesToTarget = (file: string, spec: string): boolean => {
  const r = ts.resolveModuleName(spec, path.join(ROOT, file), OPTIONS, ts.sys, CACHE).resolvedModule;
  return !!r && canon(r.resolvedFileName) === TARGET;
};

/** The uses of the hand-written types in one file's source text. `file` is repo-relative. */
export function censusOf(file: string, text: string): Census {
  const out: Census = { uses: [], refused: [] };
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits = (e: ts.Expression | undefined) => !!e && ts.isStringLiteralLike(e) && resolvesToTarget(file, e.text);
  const use = (name: string) => out.uses.push({ file, name });
  const refuse = (form: string) => out.refused.push({ file, form });
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && hits(n.moduleSpecifier)) {
      const c = n.importClause;
      if (!c) refuse("side-effect import");
      else {
        if (c.name) refuse(`default import ${c.name.text}`);
        const b = c.namedBindings;
        if (b && ts.isNamespaceImport(b)) refuse(`namespace import * as ${b.name.text}`);
        if (b && ts.isNamedImports(b)) for (const el of b.elements) use((el.propertyName ?? el.name).text);
      }
    } else if (ts.isExportDeclaration(n) && hits(n.moduleSpecifier)) {
      const c = n.exportClause;
      if (!c) refuse("export *");
      else if (ts.isNamespaceExport(c)) refuse(`export * as ${c.name.text}`);
      else for (const el of c.elements) use((el.propertyName ?? el.name).text);
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && hits(n.argument.literal as ts.Expression)) {
      let q: ts.EntityName | undefined = n.qualifier;
      while (q && ts.isQualifiedName(q)) q = q.left;
      if (q) use(q.text);
      else refuse("import type with no member");
    } else if (ts.isCallExpression(n) && hits(n.arguments[0]) &&
      (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) {
      refuse("dynamic import() / require()");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|mts|cts)$/.test(e.name) && !e.name.endsWith(".d.ts")) acc.push(p);
  }
  return acc;
};

const treeCensus = () => {
  const files = walk(SRC).map((p) => path.relative(ROOT, p).replace(/\\/g, "/")).filter((f) => f !== "src/api/types.ts");
  const all: Census = { uses: [], refused: [] };
  for (const f of files) {
    const c = censusOf(f, fs.readFileSync(path.join(ROOT, f), "utf8"));
    all.uses.push(...c.uses);
    all.refused.push(...c.refused);
  }
  const byName: Record<string, number> = {};
  for (const u of all.uses) byName[u.name] = (byName[u.name] ?? 0) + 1;
  return { files: files.length, ...all, total: all.uses.length, byName };
};

const sortKeys = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

describe("the hand-written types count", () => {
  const tree = treeCensus();

  it("matches the committed count exactly, per name", () => {
    // The instrument: a walk that saw nothing would also find zero uses.
    expect(tree.files, "files scanned").toBeGreaterThan(500);
    const was = { total: committed.total, byName: sortKeys(committed.byName) };
    const now = { total: tree.total, byName: sortKeys(tree.byName) };
    const up = Object.entries(now.byName).filter(([n, k]) => k > (was.byName[n] ?? 0));
    const down = Object.entries(was.byName).filter(([n, k]) => k > (now.byName[n] ?? 0));
    const where = (n: string) => tree.uses.filter((u) => u.name === n).map((u) => u.file);
    expect(
      up.map(([n, k]) => `${n}: ${was.byName[n] ?? 0} -> ${k}, a new use of the hand-written type; import it from src/api/generated/* (${where(n).join(", ")})`),
      "uses went UP",
    ).toEqual([]);
    expect(
      down.map(([n, k]) => `${n}: ${k} -> ${now.byName[n] ?? 0}; lower it in src/api/handTypes.count.json in this PR (total ${now.total})`),
      "uses went DOWN",
    ).toEqual([]);
    expect(now).toEqual(was);
  });

  it("every reach of types.ts names what it uses", () => {
    expect(tree.refused.map((r) => `${r.file}: ${r.form}`)).toEqual([]);
  });
});

describe("the census counts every form, and only the hand-written module", () => {
  const at = "src/lib/somewhere/file.ts";
  const names = (text: string, file = at) => censusOf(file, text).uses.map((u) => u.name);
  const refused = (text: string) => censusOf(at, text).refused.map((r) => r.form);

  it("counts named imports through the alias and relative paths, by name, with type modifiers and renames", () => {
    expect(names(`import type { A, B } from "@/api/types";`)).toEqual(["A", "B"]);
    expect(names(`import { type A, B as C } from "../../api/types";`)).toEqual(["A", "B"]);
    expect(names(`import {\n  type A,\n  type B,\n} from "./types";`, "src/api/client.ts")).toEqual(["A", "B"]);
    expect(names(`import type { A } from "@/api/types.ts";`)).toEqual(["A"]);
  });

  it("counts every spelling the compiler resolves to types.ts: baseUrl, .js, and a detour", () => {
    // gov's two probes on #79: both pass tsc with 0 errors, so both are uses.
    expect(names(`import type { Artifact } from "src/api/types";`)).toEqual(["Artifact"]);
    expect(names(`import type { Artifact } from "@/api/types.js";`)).toEqual(["Artifact"]);
    expect(names(`import type { A } from "./types.js";`, "src/api/client.ts")).toEqual(["A"]);
    expect(names(`import type { A } from "@/lib/../api/types";`)).toEqual(["A"]);
    expect(names(`let x: import("src/api/types").A;`)).toEqual(["A"]);
    expect(names(`export type { A } from "src/api/types.js";`)).toEqual(["A"]);
    expect(refused(`import * as T from "src/api/types.js";`)).toEqual(["namespace import * as T"]);
  });

  it("the resolver is the one tsc uses: tsconfig parsed clean, its options in force, the target present", () => {
    expect(TSCONFIG.error, "tsconfig.json read").toBeUndefined();
    expect(PARSED.errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")), "tsconfig.json parsed").toEqual([]);
    expect(OPTIONS.moduleResolution, "moduleResolution from tsconfig").toBe(ts.ModuleResolutionKind.Bundler);
    expect(OPTIONS.paths?.["@/*"], "the @/ alias from tsconfig").toBeDefined();
    expect(fs.existsSync(TARGET_FILE), "src/api/types.ts").toBe(true);
  });

  it("counts a re-export and an inline import type by name", () => {
    expect(names(`export type { A } from "@/api/types";`)).toEqual(["A"]);
    expect(names(`let x: import("@/api/types").A["b"];`)).toEqual(["A"]);
    expect(names(`let x: import("@/api/types").A.B;`)).toEqual(["A"]);
  });

  it("does not count another module named types, the generated module, or a mention in a comment or string", () => {
    expect(names(`import type { A } from "./types";`)).toEqual([]);
    expect(names(`import type { A } from "@/components/types";`)).toEqual([]);
    expect(names(`import type { A } from "@/api/generated/bff";`)).toEqual([]);
    expect(names(`import type { A } from "src/api/generated/bff.js";`)).toEqual([]);
    expect(names(`import type { A } from "src/api/types.d";`)).toEqual([]);
    expect(names(`// import type { A } from "@/api/types";\nconst s = 'from "@/api/types"';`)).toEqual([]);
  });

  it("refuses a form that names nothing", () => {
    expect(refused(`import * as T from "@/api/types";`)).toEqual(["namespace import * as T"]);
    expect(refused(`import T from "@/api/types";`)).toEqual(["default import T"]);
    expect(refused(`import "@/api/types";`)).toEqual(["side-effect import"]);
    expect(refused(`export * from "@/api/types";`)).toEqual(["export *"]);
    expect(refused(`export * as T from "@/api/types";`)).toEqual(["export * as T"]);
    expect(refused(`const m = await import("@/api/types");`)).toEqual(["dynamic import() / require()"]);
    expect(refused(`const m = require("@/api/types");`)).toEqual(["dynamic import() / require()"]);
  });
});

describe("the CI ratchet refuses a committed count that went up", () => {
  const base = { total: 3, byName: { A: 2, B: 1 } };
  it("passes an equal or a lower count", () => {
    expect(compare(base, base)).toEqual([]);
    expect(compare(base, { total: 2, byName: { A: 1, B: 1 } })).toEqual([]);
    expect(compare(base, { total: 1, byName: { A: 1 } })).toEqual([]);
  });
  it("refuses a higher total, a higher name, a new name, and a total that is not its names' sum", () => {
    expect(compare(base, { total: 4, byName: { A: 3, B: 1 } })).toEqual(["total went UP: 3 -> 4", "A went UP: 2 -> 3"]);
    // Traded: one name down, another up, total unchanged. Still refused.
    expect(compare(base, { total: 3, byName: { A: 1, B: 2 } })).toEqual(["B went UP: 1 -> 2"]);
    expect(compare(base, { total: 3, byName: { A: 2, C: 1 } })).toEqual(["C: a name the base did not import from types.ts (1 use(s))"]);
    expect(compare(base, { total: 2, byName: { A: 2, B: 1 } })).toEqual(["HEAD's total 2 is not the sum of its names (3)"]);
  });
});

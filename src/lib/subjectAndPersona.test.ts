/**
 * WHERE `subject_concept` AND `source_persona` ARE DRAWN, AND WHERE THEY ARE DECLARED (ruled
 * 2026-12-12: each stays on the payload of the kinds that draw it, declared; neither is sent to a
 * kind that draws neither). The producer withholds by this declaration, so a kind that draws the
 * title without declaring it loses its title, and one that declares it undrawn is sent it for
 * nothing. The drawn side is read from the interpreter's SOURCE and the packages' `reads`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ARCHETYPE_PACKAGES } from "@/archetypes/registry";
import { CONTRACTS } from "./archetypeContracts";
import { INTERPRETER_READS } from "./rawFields";

const SRC = readFileSync(path.join(__dirname, "../components/registry/SemanticInterpreter.tsx"), "utf8");

/** Every `case "X"` block that hands `field` to its card, plus every package that reads it. */
function drawnBy(field: string): string[] {
  const cases = SRC.split(/\n {4}(?=case "|default:)/).slice(1);
  const own = cases
    .filter((b) => new RegExp(`=\\{comp\\.${field}\\}`).test(b))
    .map((b) => /^case "([A-Z_]+)"/.exec(b)?.[1] ?? "default");
  const packaged = [...ARCHETYPE_PACKAGES.values()].filter((p) => p.reads.includes(field)).map((p) => p.id);
  return [...new Set([...own, ...packaged])].sort();
}
const declaredBy = (field: string) =>
  Object.values(CONTRACTS).filter((c) => c.fields && Object.hasOwn(c.fields, field)).map((c) => c.archetype).sort();

const TITLED = ["ASSET_STATE_METRIC", "CHART_WIDGET", "HAZARD_DECLARATION", "KNOWLEDGE_DOCUMENT", "PROCESS_TOPOLOGY"];

describe("subject_concept is the title on five kinds, and those five declare it", () => {
  it("drawn by exactly the five", () => expect(drawnBy("subject_concept")).toEqual(TITLED));
  it("declared by exactly the five", () => expect(declaredBy("subject_concept")).toEqual(TITLED));
});

describe("source_persona is drawn by the shared shell for every kind", () => {
  it("is declared once, for every kind, and in no one contract", () => {
    expect(INTERPRETER_READS["*"]).toEqual(["source_persona"]);
    expect(declaredBy("source_persona")).toEqual([]);
  });
});

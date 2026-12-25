/**
 * Reader for `GET /example_questions` (invincible-agent #754, c37bcab3; on master at dae054f7). Architect
 * 2026-12-08: one form for every domain, its own route separate from `/askable_measures`, each example declares
 * its action, the server filters by the caller's cells, and cortex only displays what is served.
 *
 * An example is TYPED TEXT that goes through routing: what Ask sends is the question, nothing else. The served
 * `verb` is what the example should route to; it is never sent (that would skip the routing the example is
 * there to show) and never drawn as words. Cortex never filters by `cells` and holds no list of its own.
 *
 * Only the keys drawn are read (`composed`, `examples`, `invalid`). The served cell (`persona`, `domains`,
 * `cell_source`) is the same one the measures list beside it draws, so it is not read here, and a reply is
 * not refused over a key cortex does not use.
 *
 * `composed: false` means nothing was read; it never means "none".
 *
 * Declared in the BFF snapshot from the 0.4.103 pin (8ea4abf8); `fetchExampleQuestions` calls it through the typed
 * `request`, and both client seals replay it.
 */
import { readInvalidList, type AskableRefusal, type Invalid } from "@/lib/askableMeasures";

export type ExampleRow = { question: string; verb: string; engine: string | null };

export type ExamplesRead =
  | { kind: "unreadable" }
  | { kind: "refused"; refusal: AskableRefusal }
  | { kind: "not-composed"; invalid: Invalid[] }
  | { kind: "ready"; rows: ExampleRow[]; unreadableRows: number; invalid: Invalid[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readRow(raw: unknown): ExampleRow | null {
  if (!isObj(raw)) return null;
  const { question, verb, engine } = raw;
  if (typeof question !== "string" || question.trim() === "") return null;
  if (typeof verb !== "string" || verb === "") return null;
  return { question, verb, engine: typeof engine === "string" && engine !== "" ? engine : null };
}

export function readExampleQuestions(data: unknown): ExamplesRead {
  if (!isObj(data)) return { kind: "unreadable" };
  if (typeof data.composed !== "boolean" || !Array.isArray(data.examples)) return { kind: "unreadable" };
  const invalid = readInvalidList(data.invalid);
  if (invalid === null) return { kind: "unreadable" };
  if (!data.composed) return { kind: "not-composed", invalid };
  const rows: ExampleRow[] = [];
  let unreadableRows = 0;
  for (const e of data.examples) {
    const r = readRow(e);
    if (r) rows.push(r);
    else unreadableRows += 1;
  }
  return { kind: "ready", rows, unreadableRows, invalid };
}

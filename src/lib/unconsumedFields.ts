/**
 * PAYLOAD KEYS NO ARCHETYPE READ — R-075's missing half, made a control.
 *
 * R-075 rules that if a message string enumerates anything, the enumeration is a FIELD. That
 * catches the PRODUCER. Nothing catches the other end: a correct field, emitted by a producer
 * that did the right thing, sitting unread indefinitely because the consumer was never written.
 * Nothing fails. Nobody sees it.
 *
 * ── THE COST OF NOT HAVING THIS, measured twice in one week ───────────────────────────────
 *
 * `available` — the list of values a refused slot WILL accept — has been a field on the cost
 * engine's refusal since it was added, with the engine's own comment saying "same key as
 * VintageRequired above, so a consumer reads one field for what may I say instead". No consumer
 * was ever written: zero readers in the dispatch chain, zero in the presentation agent. It took
 * a four-hop source trace across two repos to establish that. On screen, the refusal simply
 * read as prose.
 *
 * `candidates` on an abstain is the same shape one layer over, and `uri`-versus-`verb` on the
 * exclusions trace was the same shape a week earlier — every arity exclusion discarded silently
 * over a field name, while both ends believed the trace was live.
 *
 * So: the keys a payload CARRIED that no archetype READ are listed, by name, in the HUD's
 * detailed mode. The next `available` is visible on screen the day it is emitted instead of
 * after somebody spends four hops on it.
 *
 * ── THE RAW SECTION NOW RENDERS THESE VALUES (the human's 2026-10-07 ruling) ──────────────
 *
 * This header used to say "IT REPORTS, IT NEVER RENDERS". That doctrine is OVERRULED by the
 * human's 2026-10-07 ruling (ADR-0055 amendment requested of Lane 1): what an archetype declares
 * is what draws, and EVERY OTHER payload key — except the STRUCTURAL ones (`archetypeContracts.ts`) — goes in one
 * collapsed raw section (`src/archetypes/RawFields.tsx`, fed by `src/lib/rawFields.ts`).
 *
 * `unconsumedFields()` itself is unchanged and stays NAMES ONLY: the HUD report is the same
 * finding it always was. The values are drawn by the raw section, not by this module.
 *
 * The two reasons the old doctrine gave, and how each is now answered:
 *
 * 1. "No formatter is declared, so an hours count gets printed as dollars." ANSWERED. A raw
 *    value is drawn RAW, as a JSON literal, under a label saying no rendering was declared. No
 *    units, no formatter, no number formatting — 1234.5 reads `1234.5`, never `$1,234.5`.
 * 2. "The classification may not permit the value on this surface." NOT ANSWERED BY CORTEX. It
 *    is a producer obligation: a field not permitted on this surface must not be emitted.
 *    Cortex draws whatever arrives; it cannot know what the classification permits.
 *
 * ── AN UNDECLARED ARCHETYPE REPORTS AS UNDECLARED, NOT AS ALL-UNREAD ──────────────────────
 *
 * Several bound archetypes have no contract in this repo. For those, EVERY key would look
 * unread, and a control that lists twenty keys on an ordinary card is noise that gets it
 * switched off within the week — after which the real finding has no arm at all. So the absence
 * of a declaration is its own state and says so.
 *
 * ── WHAT THIS CANNOT SEE ──────────────────────────────────────────────────────────────────
 *
 * It compares against the DECLARED set `rawFieldsOf` uses (a package's `reads` and payload
 * key, else the contract's `fields`; minus the interpreter's own reads and the drill keys
 * drawn), not against what the component actually reads. A declaration naming a field its
 * component ignores counts as read here — the
 * declared-but-unwired shape, which this does not detect and `ADR-0017`-style registration
 * seals do. It also sees only the top level: a field nested inside a declared object is
 * invisible to it.
 */
import { rawFieldsOf } from "@/lib/rawFields";

export { CONTRACTS, STRUCTURAL } from "@/lib/archetypeContracts";

export type UnconsumedReport =
  /** The component names no archetype — a different defect, and not this one's to report. */
  | { status: "no_archetype" }
  /** This repo has no contract for that archetype, so "unread" cannot be computed. */
  | { status: "no_declaration"; archetype: string }
  /** Every key the payload carried is declared by the contract. */
  | { status: "all_read"; archetype: string }
  /** Keys the payload carried that the contract does not declare. NAMES ONLY. */
  | { status: "unread"; archetype: string; keys: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Which keys of this component no archetype declared.
 *
 * Sorted, so the report is stable between renders and two cards carrying the same gap read the
 * same way.
 */
export function unconsumedFields(component: unknown): UnconsumedReport {
  if (!isRecord(component)) return { status: "no_archetype" };
  const archetype = typeof component.archetype === "string" ? component.archetype.trim() : "";
  if (!archetype) return { status: "no_archetype" };

  // THE RAW SECTION'S OWN SET (2026-12-11). This used to compare against the contract's
  // `fields` only, so it named keys the card or the interpreter DOES draw — `data_provenance`
  // (a package read, drawn by ServedProvenance) and `source_persona` (the interpreter's persona
  // label) on every finance comparison. A panel titled "nothing read" listing drawn fields sent
  // the architect to ask the engine to stop sending them. One selector now answers both: a key
  // is unread here exactly when the card's raw section draws it raw.
  const raw = rawFieldsOf(component);
  if (raw.status === "no_declaration") return { status: "no_declaration", archetype };

  const keys = Object.keys(raw.fields).sort();
  return keys.length === 0 ? { status: "all_read", archetype } : { status: "unread", archetype, keys };
}

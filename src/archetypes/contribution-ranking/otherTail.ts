/**
 * The ranking's remainder as one served row: `node_kind: "other"`, carrying the contributors it stands
 * for as `members`. Shape agreed with engine-fin on 2026-11-23 (`…-wire-shapes-agreed-walk-other-row-drill.md`
 * §2); engine-fin does not serve it yet. Today's tail is the per-row `withheld_*` pair (`readWithheldTail`).
 *
 * The row is never a ranked driver: it has no rank and is not counted as a contributor. One that does not
 * match its members is refused BY ITSELF, with the reason, and the ranked rows still draw.
 */
import { formatScaled, scaled } from "../flow-decomposition/contract";
import type { ContributionRow } from "./contract";

export interface OtherMember {
  entity_name: string;
  contribution: number;
}

export interface OtherTail {
  row: ContributionRow;
  members: OtherMember[];
  /** False when an exact amount is missing, so the sum could not be checked. */
  checked: boolean;
}

export interface Partition {
  /** What the ranking ranks, in served order. Not an array when the payload's rows are not one. */
  items: unknown;
  other: OtherTail | null;
  /** Why a row that is not a ranked contributor was not drawn, one line each. */
  refused: string[];
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const named = (v: unknown): v is string => typeof v === "string" && v !== "";
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const SIGNED_DECIMAL = /^-?\d+(\.\d+)?$/;

/** A signed decimal string as BigInt units of 10^-scale. */
const units = (exact: string, scale: number): bigint =>
  exact.startsWith("-") ? -scaled(exact.slice(1), scale) : scaled(exact, scale);
const places = (exact: string): number => (exact.split(".")[1] ?? "").length;

/** Compare the row's exact amount with the sum of its members'. "unchecked" when any is not served. */
function closure(own: unknown, members: unknown[]): "ok" | "unchecked" | { gap: string } {
  const all = [own, ...members];
  if (!all.every((e): e is string => typeof e === "string" && SIGNED_DECIMAL.test(e))) return "unchecked";
  const [total, ...parts] = all;
  const scale = Math.max(...all.map(places));
  const sum = parts.reduce((acc, e) => acc + units(e, scale), BigInt(0));
  const want = units(total, scale);
  if (sum === want) return "ok";
  return { gap: `its members sum to ${formatScaled(sum, scale)} but it is ${formatScaled(want, scale)}` };
}

function readOther(raw: Record<string, unknown>): OtherTail | string {
  if (!named(raw.entity_name)) return "the remaining row has no name";
  const at = raw.entity_name;
  if (!finite(raw.contribution)) return `${at}: it carries no contribution`;
  if (!Array.isArray(raw.members) || raw.members.length === 0) return `${at}: it carries no members`;
  const members: unknown[] = raw.members;
  if (!members.every((m): m is Record<string, unknown> => isRec(m) && named(m.entity_name) && finite(m.contribution))) {
    return `${at}: a member is missing its name or its contribution`;
  }
  const check = closure(raw.contribution_exact, members.map((m) => m.contribution_exact));
  if (typeof check === "object") return `${at}: ${check.gap}`;
  return { row: raw as unknown as ContributionRow, members: members as unknown as OtherMember[], checked: check === "ok" };
}

/** The per-row pair a producer may still send beside the other row. They must not disagree. */
function withheldConflict(items: unknown[], other: OtherTail): string | null {
  for (const r of items) {
    if (!isRec(r)) continue;
    const { withheld_contributors: n, withheld_contribution: c } = r;
    if ((n ?? null) === null && (c ?? null) === null) continue;
    if (n !== other.members.length || c !== other.row.contribution) {
      return `${other.row.entity_name}: the ranked rows state a different remainder`;
    }
  }
  return null;
}

/** Split the served rows into what is ranked and what stands for the rest. Orders nothing. */
export function partitionRows(rows: unknown): Partition {
  if (!Array.isArray(rows)) return { items: rows, other: null, refused: [] };
  const items: unknown[] = [];
  const others: Record<string, unknown>[] = [];
  const refused: string[] = [];
  for (const r of rows) {
    const kind = isRec(r) ? (r.node_kind ?? "item") : "item";
    if (kind === "item") items.push(r);
    else if (kind === "other") others.push(r as Record<string, unknown>);
    else refused.push(`a row carries a kind this card does not know: ${String(kind)}`);
  }
  if (others.length === 0) return { items, other: null, refused };
  if (others.length > 1) return { items, other: null, refused: [...refused, `${others.length} rows each claim to be the remainder`] };
  const read = readOther(others[0]);
  if (typeof read === "string") return { items, other: null, refused: [...refused, read] };
  const conflict = withheldConflict(items, read);
  if (conflict !== null) return { items, other: null, refused: [...refused, conflict] };
  return { items, other: read, refused };
}

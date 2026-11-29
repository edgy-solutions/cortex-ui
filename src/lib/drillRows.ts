/**
 * drillRows -- the rows an amount was computed from: the reader and the request shapes. Pure, no transport.
 *
 * INERT. Built against engine-fin's shapes (invincible-agent #590 at 1168d216, a draft; its packet
 * `sessions/2026-11-28-packet-fin-to-74-cortex-the-drill-shapes.md`) and mounted nowhere: the BFF's drill
 * routes are lane 74's, so there is no `DrillSource` over HTTP here. 74 named them on 2026-11-29: the page
 * is `POST /finance/measure/fin_drill_rows` with `{params: {drill, offset, limit}}`, an existing route whose
 * verb is unreleased; the download is `POST /finance/drill_rows/download` with `{params: {drill, format}}`,
 * which does not exist yet. The architect, via Chris, 2026-11-29: "don't put it on the menu until 74's routes
 * are in a release cortex pins."
 *
 * `drill` IS OPAQUE. A non-empty string, carried byte for byte: never parsed, trimmed, built or checked
 * for a prefix. Absent means the answer offers no rows for that amount, and `drill_unavailable` says why.
 *
 * WHAT A REFUSAL SAYS IS THE SERVER'S. It is read by the KEYS it carries, never by its code: whatever
 * carries two as-ofs names both. `data_as_of: null` is a served fact (the data states no as-of).
 */
import { readPolicyRefusal, type PolicyRefusal } from "@/lib/policyRefusal";
import { readServedProvenance } from "@/archetypes/ServedProvenance";

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

// -- What an answer offers ---------------------------------------------------------

/** One amount whose rows can be opened. `rowCount` is null when the answer carried none. */
export interface DrillTarget {
  path: string[];
  kind: "edge" | "member";
  drill: string;
  rowCount: number | null;
}

/** The amounts of a served flow table that offer their rows, each edge followed by its sink's members. */
export function readDrillTargets(rows: unknown): DrillTarget[] {
  const out: DrillTarget[] = [];
  const offer = (raw: unknown, kind: DrillTarget["kind"]) => {
    if (!isRec(raw)) return;
    const { target, drill, row_count } = raw;
    if (!Array.isArray(target) || target.length === 0 || !target.every((s) => typeof s === "string")) return;
    if (typeof drill !== "string" || drill === "") return;
    out.push({ path: target as string[], kind, drill, rowCount: count(row_count) });
  };
  for (const edge of Array.isArray(rows) ? rows : []) {
    offer(edge, "edge");
    if (isRec(edge) && Array.isArray(edge.members)) for (const m of edge.members) offer(m, "member");
  }
  return out;
}

/** Why an answer offers no rows, as served; null when it says nothing. */
export const readDrillUnavailable = (envelope: unknown): string | null =>
  isRec(envelope) ? text(envelope.drill_unavailable) : null;

// -- The requests ------------------------------------------------------------------

export const DRILL_PAGE_DEFAULT = 50;
export const DRILL_PAGE_MAX = 500;

/** The verb takes 1 to 500; anything else is a 400. */
export const drillLimit = (n: number): number => Math.min(DRILL_PAGE_MAX, Math.max(1, Math.trunc(n)));

export interface DrillPageParams {
  drill: string;
  offset: number;
  limit: number;
}

/** Exactly the three keys the verb takes; any other is a 400. */
export function drillPageParams(drill: string, offset: number, limit: number = DRILL_PAGE_DEFAULT): DrillPageParams {
  return { drill, offset: Math.max(0, Math.trunc(offset)), limit: drillLimit(limit) };
}

export interface DrillDownloadParams {
  drill: string;
  format: string;
}

export interface DrillFile {
  blob: Blob;
  /** From Content-Disposition; null when the server named none. */
  filename: string | null;
}

/** The seam 74's routes fill. A refusal is thrown as the axios error, its JSON body already parsed. */
export interface DrillSource {
  page(params: DrillPageParams): Promise<unknown>;
  download(params: DrillDownloadParams): Promise<DrillFile>;
}

// -- The page ----------------------------------------------------------------------

export interface DrillPage {
  ok: true;
  provenance: string | undefined;
  columns: { name: string; label: string }[];
  rows: Record<string, unknown>[];
  totalCount: number;
  offset: number;
  downloads: { label: string; format: string }[];
}

export type DrillPageRead = DrillPage | { ok: false; detail: string };

const bad = (detail: string): DrillPageRead => ({ ok: false, detail });

/** One page, or what is wrong with it. A key the engine may add is ignored. */
export function readDrillPage(body: unknown): DrillPageRead {
  if (!isRec(body)) return bad("the page is not an object");
  const { columns, rows } = body;
  if (!Array.isArray(columns) || columns.length === 0) return bad("columns is missing, not a list, or empty");
  const cols: DrillPage["columns"] = [];
  for (const c of columns) {
    const name = isRec(c) ? text(c.name) : null;
    if (name === null) return bad("a column has no name");
    cols.push({ name, label: text((c as Record<string, unknown>).label) ?? name });
  }
  if (!Array.isArray(rows) || !rows.every(isRec)) return bad("rows is not a list of rows");
  const totalCount = count(body.total_count);
  const offset = count(body.offset);
  if (totalCount === null) return bad("total_count is not a whole number");
  if (offset === null) return bad("offset is not a whole number");
  if (rows.length > 0 && offset + rows.length > totalCount) {
    return bad(`rows ${offset + 1} to ${offset + rows.length} do not fit a total of ${totalCount}`);
  }
  const downloads: DrillPage["downloads"] = [];
  for (const d of Array.isArray(body.downloads) ? body.downloads : []) {
    const format = isRec(d) ? text(d.format) : null;
    if (format !== null) downloads.push({ format, label: text((d as Record<string, unknown>).label) ?? format });
  }
  return { ok: true, provenance: readServedProvenance(body.data_provenance), columns: cols, rows, totalCount, offset, downloads };
}

/** What a cell shows, or null when the row holds nothing. Money is its exact string twin, never the float. */
export function drillCell(row: Record<string, unknown>, column: string): string | null {
  const exact = row[`${column}_exact`];
  return typeof exact === "string" ? exact : plain(row[column]);
}

function plain(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map((x) => plain(x) ?? "").join("; ");
  if (isRec(v)) return Object.entries(v).map(([k, x]) => `${k}: ${plain(x) ?? ""}`).join("; ");
  return String(v);
}

export const drillCellIsNumber = (row: Record<string, unknown>, column: string): boolean => typeof row[column] === "number";

/**
 * The answer counted N rows under an amount and the page counts M: say so, and draw neither as THE total.
 * Null when they agree, or when the answer carried no count to compare.
 */
export function drillCountNote(target: Pick<DrillTarget, "rowCount">, page: Pick<DrillPage, "totalCount">): string | null {
  if (target.rowCount === null || target.rowCount === page.totalCount) return null;
  return `The answer counted ${target.rowCount} ${target.rowCount === 1 ? "row" : "rows"} under this amount; the server now reads ${page.totalCount}.`;
}

// -- The refusal -------------------------------------------------------------------

export interface DrillRefusal {
  status: number;
  /** Drawn as served. */
  message: string;
  /** Only on a refusal that carries an as-of pair; `data` null = the data now states none. */
  asOf: { answer: string; data: string | null } | null;
  policy: PolicyRefusal | null;
}

/** The server's refusal, or null when nothing answered (a network failure is not a refusal). */
export function readDrillRefusal(err: unknown): DrillRefusal | null {
  const res = isRec(err) && isRec(err.response) ? err.response : null;
  if (res === null || typeof res.status !== "number") return null;
  const raw = isRec(res.data) ? res.data.detail : null;
  const d = isRec(raw) ? raw : {};
  const message =
    text(raw) ??
    text(d.message) ??
    text(d.question) ??
    text(d.not_in_model) ??
    text(d.error) ??
    `${res.status} ${typeof res.statusText === "string" ? res.statusText : ""}`.trimEnd();
  const answer = text(d.answer_as_of);
  return {
    status: res.status,
    message,
    asOf: answer === null ? null : { answer, data: text(d.data_as_of) },
    policy: readPolicyRefusal(err),
  };
}

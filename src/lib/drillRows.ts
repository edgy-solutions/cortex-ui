/**
 * drillRows -- the rows an amount was computed from: the reader and the request shapes. Pure, no transport.
 *
 * Built against engine-fin's shapes (invincible-agent #590) and lane 74's two BFF routes (#603), both in
 * invincible-agent-0.4.94 (8c63f83a). The requests are sent by `fetchDrillPage` and `downloadDrillRows` in
 * `src/api/client.ts`. The architect, via Chris, 2026-12-01: "Mount the drill panel, shown only where the
 * server serves a drill target."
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

/** One amount whose rows can be opened. `rowCount` is null when the answer's count is not a whole number. */
export interface DrillTarget {
  /** What the served answer calls the amount. Never read from `drill`. */
  path: string[];
  drill: string;
  rowCount: number | null;
}

/** The keys that name an object; the first one carried wins. */
const NAME_KEYS = ["label", "entity_name", "instance_label", "period"] as const;

/** What an object calls itself: a flow node's whole path, else one name under what it sits in. */
function ownPath(node: Record<string, unknown>, at: string[]): string[] | null {
  const { target } = node;
  if (Array.isArray(target) && target.length > 0 && target.every((s) => typeof s === "string")) return target as string[];
  for (const key of NAME_KEYS) {
    const v = text(node[key]);
    if (v !== null) return [...at, v];
  }
  return null;
}

/** A served series' label by its key, where the answer declares its series. */
function seriesLabels(component: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of Array.isArray(component.series) ? component.series : []) {
    const key = isRec(s) ? text(s.key) : null;
    const label = isRec(s) ? text(s.label) : null;
    if (key !== null && label !== null) out.set(key, label);
  }
  return out;
}

/**
 * Every amount of a served answer that offers its rows, at any depth and in the order served. Which
 * archetype it is does not matter: the engine marks an amount with `drill` AND `row_count` together,
 * so an object carrying both is a target, and one carrying `drill` alone is some other field's name.
 */
export function readDrillTargets(component: unknown): DrillTarget[] {
  const out: DrillTarget[] = [];
  if (!isRec(component)) return out;
  const labels = seriesLabels(component);
  // `at` is the nearest named ancestor's path; `key` is where this value sits under it.
  const visit = (v: unknown, at: string[], key: string, listItem: boolean): void => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => visit(x, at, `${key} ${i + 1}`, true));
      return;
    }
    if (!isRec(v)) return;
    const root = v === component;
    const named = root ? null : ownPath(v, at);
    const here = named ?? (root ? ["this answer"] : [...at, labels.get(key) ?? key]);
    if ("row_count" in v && typeof v.drill === "string" && v.drill !== "") {
      out.push({ path: here, drill: v.drill, rowCount: count(v.row_count) });
    }
    // An unnamed object only groups; a name, or a place in a list, goes into the path below it.
    const below = root ? [] : (named ?? (listItem ? here : at));
    // `components` are answers of their own, each drawn and read by itself.
    for (const [k, x] of Object.entries(v)) if (k !== "components") visit(x, below, k, false);
  };
  visit(component, [], "", false);
  return out;
}

/** Why an answer offers no rows, as served; null when it says nothing. */
export const readDrillUnavailable = (envelope: unknown): string | null =>
  isRec(envelope) ? text(envelope.drill_unavailable) : null;

/** The most rows one download holds (`limits: {max_rows}`, #625). Null unless it is that shape and nothing more. */
export function readDownloadLimit(envelope: unknown): number | null {
  const l = isRec(envelope) ? envelope.limits : null;
  if (!isRec(l) || Object.keys(l).length !== 1) return null;
  const n = l.max_rows;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * The envelope keys `DrillPanel` draws for this answer, so the raw section need not draw them again. A value
 * the panel cannot read is not listed and stays raw: hidden here means drawn there.
 */
export function drillKeysDrawn(component: unknown): string[] {
  const keys: string[] = [];
  if (readDrillUnavailable(component) !== null) keys.push("drill_unavailable");
  if (readDownloadLimit(component) !== null && readDrillTargets(component).length > 0) keys.push("limits");
  return keys;
}

// -- The requests ------------------------------------------------------------------

/** The page's verb, under the declared `POST /finance/measure/{fn}`. */
export const DRILL_PAGE_VERB = "fin_drill_rows";
/** The file's route (invincible-agent #603). In the BFF snapshot from the 0.4.103 pin (8ea4abf8). */
export const DRILL_DOWNLOAD_PATH = "/finance/drill_rows/download";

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

/** The two requests. A refusal is thrown as the axios error, its JSON body already parsed. */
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

/**
 * answerControls — the pure reading side of the live settings controls (#666 section 9.3),
 * behind the `answerControls` flag.
 *
 * Nothing here talks to the network. The server serves a `controls` block beside
 * `resolved_intent` on the body route; cortex reads it, decides which params it can draw as a
 * control, and builds the re-run body from ONLY values the server offered. A value the server did
 * not offer is never sent: `buildRerunBody` returns `null` and the caller sends nothing.
 *
 * Step 2 draws only `kind: "one"` as a control. Everything else is drawn as text, as today.
 */

export interface ControlOption {
  value: string;
  label: string;
}

/**
 * One served param. Fields the wire could get wrong are typed `unknown` on purpose: `drawAs`
 * decides what is a control, so a malformed field is "text", never a guess.
 */
export interface ControlParam {
  name: string;
  label?: string;
  kind: string;
  required?: boolean;
  value?: unknown;
  value_label?: unknown;
  source?: string;
  options?: unknown;
  search?: unknown;
  /** Passed through untouched. */
  referent?: unknown;
}

/** One served output dimension (17.8.1 item 4). `refers_to` is passed through untouched. */
export interface ControlDimension {
  dimension: string;
  label: string | null;
  refers_to: unknown;
  uses: string[];
}

export interface AnswerControls {
  of: string;
  measure: string;
  measure_version: string;
  params: ControlParam[];
  /** "allowed", or the server's reason sentence. Read it with `rerunAllowed`. */
  rerun: unknown;
  dimensions: ControlDimension[];
}

/** The body of a re-run. No `filters`, `measure` or `verb` key in step 2. */
export interface RerunBody {
  of: string;
  bindings: Record<string, string>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** `controls` as served -> the block; `undefined` when absent, not a record, or `params` is not an array. */
export function readControls(raw: unknown): AnswerControls | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.params)) return undefined;
  // An entry that is not a record with a string name cannot be drawn or sent; it is left out.
  const params = raw.params.filter((p): p is ControlParam => isRecord(p) && typeof p.name === "string" && typeof p.kind === "string");
  const dimensions: ControlDimension[] = [];
  if (Array.isArray(raw.dimensions)) {
    for (const d of raw.dimensions) {
      if (!isRecord(d) || typeof d.dimension !== "string" || d.dimension === "") continue;
      dimensions.push({
        dimension: d.dimension,
        label: typeof d.label === "string" ? d.label : null,
        refers_to: d.refers_to,
        uses: Array.isArray(d.uses) ? d.uses.filter((u): u is string => typeof u === "string") : [],
      });
    }
  }
  return { of: str(raw.of), measure: str(raw.measure), measure_version: str(raw.measure_version), params, rerun: raw.rerun, dimensions };
}

export type Drawn = { as: "select" } | { as: "search" } | { as: "text"; why: string };

/** How a param is drawn. `why` is a short fixed phrase for tests, never shown to the person. */
export function drawAs(param: ControlParam): Drawn {
  if (param.kind !== "one") return { as: "text", why: "kind not drawn as a control" };
  const hasOptions = param.options !== undefined;
  const hasSearch = param.search === true;
  if (hasOptions && hasSearch) return { as: "text", why: "both options and search" };
  if (!hasOptions && !hasSearch) return { as: "text", why: "neither options nor search" };
  if (param.value !== undefined && typeof param.value !== "string") return { as: "text", why: "value not a string" };
  if (hasSearch) return { as: "search" };
  const opts = param.options;
  if (!Array.isArray(opts) || !opts.every((o) => isRecord(o) && typeof o.value === "string")) {
    return { as: "text", why: "option value not a string" };
  }
  return { as: "select" };
}

/** The options of a select param, as served (label falls back to the value when it is not a string). */
export function optionsOf(param: ControlParam): ControlOption[] {
  if (!Array.isArray(param.options)) return [];
  return param.options.filter(isRecord).filter((o) => typeof o.value === "string").map((o) => ({ value: o.value as string, label: typeof o.label === "string" ? o.label : (o.value as string) }));
}

/** `true` only for exactly "allowed"; otherwise the server's sentence. */
export function rerunAllowed(c: AnswerControls): true | string {
  if (c.rerun === "allowed") return true;
  return typeof c.rerun === "string" ? c.rerun : "re-run not available";
}

/** options ∪ the served value ∪ the values the search route returned for THIS param on THIS answer. */
export function offeredValues(param: ControlParam, searched: readonly string[]): Set<string> {
  const out = new Set<string>();
  if (Array.isArray(param.options)) for (const o of param.options) if (isRecord(o) && typeof o.value === "string") out.add(o.value);
  if (typeof param.value === "string") out.add(param.value);
  for (const s of searched) out.add(s);
  return out;
}

/**
 * The body to send, or `null` (send nothing) when any value is not one the server offered, or
 * `chosen` names a param that is not drawn as a control. Text-drawn params are left out: the server
 * keeps their stored value and source (#666 9.2 step 6).
 */
export function buildRerunBody(c: AnswerControls, chosen: Record<string, string>, searched: Record<string, string[]>): RerunBody | null {
  const drawn = new Map<string, ControlParam>();
  for (const p of c.params) if (drawAs(p).as !== "text") drawn.set(p.name, p);
  for (const name of Object.keys(chosen)) if (!drawn.has(name)) return null;
  const bindings: Record<string, string> = {};
  for (const [name, p] of drawn) {
    const v = Object.prototype.hasOwnProperty.call(chosen, name) ? chosen[name] : typeof p.value === "string" && p.value !== "" ? p.value : undefined;
    if (v === undefined) continue;
    if (typeof v !== "string" || !offeredValues(p, searched[name] ?? []).has(v)) return null;
    bindings[name] = v;
  }
  return { of: c.of, bindings };
}

/**
 * "failed" is PROPOSED by Lane 1 and still open to objection from fin and the architect; if it is
 * not ratified it goes, and a "failed" then reads as value_refused like any other unknown word.
 */
export type RerunOutcome = "applied" | "value_refused" | "measure_refused" | "failed";

/**
 * A re-run ends with `final_payload` then `stream_end`, with no new event (architect). The
 * `final_payload` data carries `{id, rerun_of, outcome}`; this reads that data object. An unknown
 * or missing `outcome` reads as `value_refused` (`failed` is the one exception: the run failed, and
 * the card draws the ordinary failure card, not a refusal): hiding is the safe default (#666 17.7 (2)).
 */
export function readRerunEnd(raw: unknown): { id: string; rerun_of: string; outcome: RerunOutcome } | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id === "" || typeof raw.rerun_of !== "string" || raw.rerun_of === "") return null;
  const outcome: RerunOutcome = raw.outcome === "applied" || raw.outcome === "measure_refused" || raw.outcome === "failed" ? raw.outcome : "value_refused";
  return { id: raw.id, rerun_of: raw.rerun_of, outcome };
}

export type RerunRefusal =
  | { kind: "body_refused"; reason: string }
  | { kind: "not_here"; reason: string }
  | { kind: "not_newest"; newest: string | null; reason: string }
  | { kind: "other"; status: number; reason: string };

/**
 * The refusals key on `detail.cause` ONLY: producer `_rerun_refusal` raises `detail={"cause", "message", **extra}`
 * (invincible-agent gateway.py at 519d269b). Lane 1's 12-05 packet named the field `error`, wrongly.
 */
function errorIs(body: unknown, token: string): boolean {
  return isRecord(body) && isRecord(body.detail) && body.detail.cause === token;
}

/** The server's own sentence, if any. Never composed here. */
function reasonOf(body: unknown): string {
  if (typeof body === "string") return body;
  if (!isRecord(body)) return "";
  const d = body.detail;
  if (typeof d === "string") return d;
  if (isRecord(d)) for (const k of ["message", "reason", "detail"]) if (typeof d[k] === "string") return d[k] as string;
  for (const k of ["message", "reason"]) if (typeof body[k] === "string") return body[k] as string;
  // No sentence: the server's CODE, verbatim.
  if (isRecord(d)) for (const k of ["cause", "error"]) if (typeof d[k] === "string" && d[k] !== "") return d[k] as string;
  for (const k of ["cause", "error"]) if (typeof body[k] === "string" && body[k] !== "") return body[k] as string;
  return "";
}

/** A pre-stream refusal. Never invents wording from the status beyond these kinds. */
export function readRerunRefusal(status: number, body: unknown): RerunRefusal {
  if (status === 422 && errorIs(body, "rerun_body_refused")) return { kind: "body_refused", reason: reasonOf(body) };
  if (status === 404) return { kind: "not_here", reason: reasonOf(body) };
  if (status === 409 && errorIs(body, "rerun_not_newest")) {
    // `detail.newest` ONLY, and only when `detail.cause` is rerun_not_newest (the guard above).
    const d = (body as { detail: Record<string, unknown> }).detail;
    const newest = typeof d.newest === "string" && d.newest !== "" ? d.newest : null;
    return { kind: "not_newest", newest, reason: reasonOf(body) };
  }
  return { kind: "other", status, reason: reasonOf(body) };
}

/**
 * Ids that no other id names as its `rerun_of`, in the input order. `rerunOf` is newId -> ofId.
 * (`accepted_at` ordering waits for the projection column.)
 */
export function chainHeads(ids: string[], rerunOf: Record<string, string>): string[] {
  const superseded = new Set(Object.values(rerunOf));
  return ids.filter((id) => !superseded.has(id));
}

/**
 * canvasSettings — the pure side of the canvas settings bar (#666 17, `canvasSettings` flag).
 *
 * The SERVER matches canvas settings to cards (a card's parameter of that class, else "is one of" on a
 * filterable dimension of that class, else unaffected; 17.8.1, confirmed by the architect 2026-12-05).
 * Cortex matches nothing: it draws the bar and every card from what the server serves. `classOf` only
 * LABELS the server's case; it never decides one. Nothing here talks to the network or the store, and
 * cortex holds no list of measures, kinds, groups or params.
 */
import type { AnswerControls, RerunOutcome } from "@/lib/answerControls";
import type { ServedCard, ServedCase, ServedSetting } from "@/lib/canvasTransport";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A pair key that cannot collide and stays printable: it is also a DOM attribute value. */
const pairKey = (a: string, b: string): string => JSON.stringify([a, b]);
export const settingKey = (referent: string, kind: string): string => pairKey(referent, kind);
export const canvasCardKey = (canvasId: string, answerId: string): string => pairKey(canvasId, answerId);

/** An absolute URI: a scheme, a colon, then no whitespace. The page names every class by its FULL URI. */
const ABSOLUTE_URI = /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/;

/**
 * The class a declaration refers to, or null when it refers to none. Settings are matched BY CLASS.
 *
 * The page "what each output declares" (74 and fin, 2026-12-05, with fin's change 1) gives `refers_to`
 * three forms: `{class: <full URI>}`, `attribute` and `value`. Absent is refused and never means
 * attribute. Its canvas line: a dimension with a class `refers_to` is matched across cards by its
 * class, exactly as a parameter's referent is, and an `attribute` one stays on its card.
 *
 * The SAFE set is enumerated, not the refused one. Exactly two shapes name a class: a full-URI
 * string (a parameter's `referent`, as served today) and `{class: <full URI>}`. Everything else names
 * none and stays on its card: `attribute`, `value`, absent, `""`, a short name, or any other object.
 * A form nobody has thought of yet falls on that side by default.
 *
 * Step 5: display only — it labels the server's case, it never matches.
 */
export function classOf(ref: unknown): string | null {
  const v = isRecord(ref) ? ref.class : ref;
  return typeof v === "string" && ABSOLUTE_URI.test(v) ? v : null;
}

/** An unknown or missing outcome is `value_refused`: hiding is the safe default (#666 17.7 (2)). */
const OUTCOME_FALLBACK: RerunOutcome = "value_refused";
export function normalizeOutcome(raw: unknown): RerunOutcome {
  if (raw === "applied" || raw === "measure_refused" || raw === "failed") return raw;
  return OUTCOME_FALLBACK;
}

export type CardPhase = "running" | "finished" | "not_applied" | "unaffected";

const isFollowed = (cs: ServedCase): boolean => cs.appliedAs === "parameter" || cs.appliedAs === "filter";

/** 17.8.1 item 7, row for row. `pending` wins over everything; an outcome refers only to the current version. */
export function cardPhase(c: ServedCard): CardPhase {
  if (c.pending !== null) return "running";
  if (c.outcome !== undefined) return "finished";
  if (c.cases.some(isFollowed)) return "not_applied";
  return "unaffected";
}

export type NotOfferedCode = "options_not_read" | "search" | "no_shared_value";
export const NOT_OFFERED_SENTENCE: Record<NotOfferedCode, string> = {
  options_not_read: "not offered: a card's options were not read",
  search: "not offered: a card draws this as a search",
  no_shared_value: "not offered: no value fits every card",
};
export const NOT_OFFERED_GENERIC = "not offered";

/** Each known code its own sentence; an unknown or missing code the generic one. Own-property lookup only
 *  (so "toString"/"__proto__" are unknown codes, not prototype hits). */
export function notOfferedSentence(code: string | undefined): string {
  if (code !== undefined && Object.prototype.hasOwnProperty.call(NOT_OFFERED_SENTENCE, code)) return NOT_OFFERED_SENTENCE[code as NotOfferedCode];
  return NOT_OFFERED_GENERIC;
}

/** The set settings: those with a value. */
export function setSettings(settings: readonly ServedSetting[]): ServedSetting[] {
  return settings.filter((s) => s.value !== null);
}

/** The SET setting with the same referent AND kind as a served case, else null. Display only; never a match. */
export function settingOfCase(cs: ServedCase, settings: readonly ServedSetting[]): ServedSetting | null {
  return setSettings(settings).find((s) => s.referent === cs.referent && s.kind === cs.kind) ?? null;
}

export const shownValue = (s: ServedSetting): string => s.valueLabel ?? s.value ?? "";

/**
 * The bar's progress line, over the AFFECTED cards (appliedAs parameter|filter). `expired` = pending ids whose
 * wait ran out (they count as settled and not applied).
 */
export function canvasProgress(
  cards: readonly ServedCard[],
  expired: Readonly<Record<string, true>>,
): { of: number; running: number; settled: number; applied: number; notApplied: string[]; notYet: number } {
  const out = { of: 0, running: 0, settled: 0, applied: 0, notApplied: [] as string[], notYet: 0 };
  for (const c of cards) {
    if (!c.cases.some(isFollowed)) continue;
    out.of++;
    const phase = cardPhase(c);
    if (phase === "running") {
      if (c.pending !== null && expired[c.pending]) {
        out.settled++;
        out.notApplied.push(c.itemId);
      } else out.running++;
    } else if (phase === "finished") {
      out.settled++;
      if (normalizeOutcome(c.outcome) === "applied") out.applied++;
      else out.notApplied.push(c.itemId);
    } else if (phase === "not_applied") out.notYet++;
  }
  return out;
}

/** What a card's own Settings shows of the canvas. */
export interface CanvasCardView {
  /** row name (param name or dimension name) -> the canvas value it holds, read-only. */
  fromCanvas: Record<string, { label: string; valueLabel: string; as: "parameter" | "filter" }>;
  /** Labels of set settings this card does not follow. */
  notUsed: string[];
}

/**
 * fromCanvas: ONLY when phase is finished and normalizeOutcome(outcome) === "applied"; one row per case that is
 *   parameter|filter, has landedOn, and names a set setting (same referent AND kind).
 * notUsed: every "unaffected" case naming a set setting, in ANY phase (the server states it per setting).
 * Returns a view (possibly with both empty, e.g. while the case is still running or its value was refused: the
 *   card is still ON a canvas, so its own controls stay behind the toggle) whenever AT LEAST ONE case names a set
 *   setting; undefined only when no case does.
 */
export function canvasCardView(c: ServedCard, settings: readonly ServedSetting[], _controls?: AnswerControls): CanvasCardView | undefined {
  const view: CanvasCardView = { fromCanvas: {}, notUsed: [] };
  let named = false;
  const applied = cardPhase(c) === "finished" && normalizeOutcome(c.outcome) === "applied";
  for (const cs of c.cases) {
    const s = settingOfCase(cs, settings);
    if (!s) continue;
    named = true;
    if (cs.appliedAs === "unaffected") view.notUsed.push(s.label || s.referent);
    else if (applied && cs.landedOn !== null) view.fromCanvas[cs.landedOn] = { label: s.label || cs.landedOn, valueLabel: shownValue(s), as: cs.appliedAs };
  }
  return named ? view : undefined;
}

/** Cortex's wait after a card is dropped or removed before it re-reads: the layout save is debounced (17.8.1 item 4). */
export const CANVAS_REREAD_AFTER_LAYOUT_MS = 3000;

/** m:ss */
export function formatLimit(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Cortex's fallback wait when the server named no limit. */
export const CANVAS_WAIT_FALLBACK_MS = 10 * 60 * 1000;
/** Added to the server's limit before cortex gives up. */
export const CANVAS_WAIT_GRACE_MS = 30 * 1000;

/** The failure card's sentence when no result arrived. */
export function noResultSentence(deadlineMs: number | null | undefined): string {
  return typeof deadlineMs === "number"
    ? `No result arrived before the server's limit (${formatLimit(deadlineMs)}).`
    : `cortex stopped waiting after ${formatLimit(CANVAS_WAIT_FALLBACK_MS)}; the server named no limit.`;
}

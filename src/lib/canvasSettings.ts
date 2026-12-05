/**
 * canvasSettings — the pure side of the canvas settings bar (#666 17, `canvasSettings` flag).
 *
 * Nothing here talks to the network or the store. A canvas setting is DERIVED, never listed: a
 * parameter is one when two or more DISTINCT cards declare a parameter of the same CLASS (its
 * `referent`, read by `classOf`) AND the same `kind` (#666 17.2; the server's `canvas_setting` row is
 * keyed the same way, 17.4.2), read from each card's `resolved_intent.settings`. Parameter names play
 * no part in the match, and cortex holds no list of measures, kinds, groups or params.
 *
 * A card's output DIMENSIONS are not read yet. The page's canvas line covers them, but nothing serves
 * them: the envelope that states them is fin's step-3 work, and the canvas route (step 5) does not yet
 * say what it sends for a dimension. They join through `classOf` once both are served.
 */
import { drawAs, optionsOf, type AnswerControls, type ControlOption, type RerunOutcome } from "@/lib/answerControls";
import type { CanvasAdmissionEntry, CanvasChangeRequest, CanvasSetting } from "@/lib/canvasTransport";

export type { CanvasSetting };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One card on the canvas: the answer it draws and that answer's `resolved_intent.settings`. */
export interface CardInput {
  answerId: string;
  settings: unknown;
}

export interface GlobalMember {
  answerId: string;
  /** The key this card's `settings` serves the param under (used only to find that card's own `controls` entry). */
  param: string;
  label?: string;
}

export interface GlobalSetting {
  referent: string;
  kind: string;
  /** In canvas order. */
  members: GlobalMember[];
}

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
 */
export function classOf(ref: unknown): string | null {
  const v = isRecord(ref) ? ref.class : ref;
  return typeof v === "string" && ABSOLUTE_URI.test(v) ? v : null;
}

/**
 * The canvas's global settings. A parameter that refers to no class is never global (this is also why
 * group-by, which has no class referent, never is: no name is special-cased here). A card that
 * declares TWO params with the same referent and kind is NOT a member of that setting: cortex
 * cannot choose between them, so it keeps both on the card's own controls.
 */
export function deriveGlobals(cards: readonly CardInput[]): GlobalSetting[] {
  const byKey = new Map<string, { referent: string; kind: string; perCard: Map<string, GlobalMember[]> }>();
  const seen = new Set<string>();
  for (const c of cards) {
    if (seen.has(c.answerId)) continue;
    seen.add(c.answerId);
    if (!isRecord(c.settings)) continue;
    for (const [param, raw] of Object.entries(c.settings)) {
      if (!isRecord(raw)) continue;
      const referent = classOf(raw.referent);
      const { kind } = raw;
      if (referent === null || typeof kind !== "string" || kind === "") continue;
      const k = settingKey(referent, kind);
      let g = byKey.get(k);
      if (!g) byKey.set(k, (g = { referent, kind, perCard: new Map() }));
      const list = g.perCard.get(c.answerId) ?? [];
      list.push({ answerId: c.answerId, param, ...(typeof raw.label === "string" && raw.label !== "" ? { label: raw.label } : {}) });
      g.perCard.set(c.answerId, list);
    }
  }
  const out: GlobalSetting[] = [];
  for (const g of byKey.values()) {
    const members = [...g.perCard.values()].filter((l) => l.length === 1).map((l) => l[0]!);
    if (members.length >= 2) out.push({ referent: g.referent, kind: g.kind, members });
  }
  return out;
}

export type NotOfferedWhy = "no_options_read" | "not_a_select" | "no_common_value";
export type BarOptions = { offered: true; options: ControlOption[] } | { offered: false; why: NotOfferedWhy };

/** The fixed sentence a bar shows for a setting it cannot offer. */
export const NOT_OFFERED_TEXT: Record<NotOfferedWhy, string> = {
  no_options_read: "not offered: a card's options were not read",
  not_a_select: "not offered: a card draws this as a search or text",
  no_common_value: "not offered: no value fits every card",
};

/**
 * Only values every member's options read allows. A member with no `controls` (or no such param), a
 * `search` or `text` param, or an empty intersection means the setting is shown and not offered.
 * An option's label is the one the first member (canvas order) serves for that value.
 */
export function barOptions(g: GlobalSetting, controlsByAnswer: Readonly<Record<string, AnswerControls | undefined>>): BarOptions {
  const lists: ControlOption[][] = [];
  for (const m of g.members) {
    const p = controlsByAnswer[m.answerId]?.params.find((x) => x.name === m.param);
    if (!p) return { offered: false, why: "no_options_read" };
    if (drawAs(p).as !== "select") return { offered: false, why: "not_a_select" };
    lists.push(optionsOf(p));
  }
  const [first, ...rest] = lists;
  const options = (first ?? []).filter((o) => rest.every((l) => l.some((x) => x.value === o.value)));
  if (options.length === 0) return { offered: false, why: "no_common_value" };
  return { offered: true, options };
}

/** The setting's label: the first member that serves one, else that card's param key. */
export function settingLabel(g: GlobalSetting): string {
  return g.members.find((m) => m.label)?.label ?? g.members[0]?.param ?? "";
}

/** The value's label as the first member serves it (cortex makes none); the value itself when none is served. */
export function valueLabel(g: GlobalSetting, controlsByAnswer: Readonly<Record<string, AnswerControls | undefined>>, value: string): string {
  for (const m of g.members) {
    const p = controlsByAnswer[m.answerId]?.params.find((x) => x.name === m.param);
    const o = p ? optionsOf(p).find((x) => x.value === value) : undefined;
    if (o) return o.label;
  }
  return value;
}

/**
 * The ONE request of a bar change: the canvas, the WHOLE set (every set setting, with `change`
 * replacing its entry or joining), the version the bar was read at, and each answer id once.
 */
export function buildCanvasChange(a: {
  canvasId: string;
  current: readonly CanvasSetting[];
  change?: CanvasSetting;
  settingVersion: number;
  answerIds: readonly string[];
}): CanvasChangeRequest {
  const merged = a.current.map((s) => (a.change && s.referent === a.change.referent && s.kind === a.change.kind ? a.change : s));
  if (a.change && !merged.includes(a.change)) merged.push(a.change);
  return { canvasId: a.canvasId, settings: merged, settingVersion: a.settingVersion, answerIds: [...new Set(a.answerIds)] };
}

/** An unknown or missing outcome is `value_refused`: hiding is the safe default (#666 17.7 (2)). */
const OUTCOME_FALLBACK: RerunOutcome = "value_refused";
export function normalizeOutcome(raw: unknown): RerunOutcome {
  if (raw === "applied" || raw === "measure_refused" || raw === "failed") return raw;
  return OUTCOME_FALLBACK;
}

/** The outcome an entry has now: what landed, else the admission's own (a refusal at admission), else none yet. */
export function outcomeOf(e: CanvasAdmissionEntry, landed: Readonly<Record<string, string>>): RerunOutcome | undefined {
  if (landed[e.answerId] !== undefined) return normalizeOutcome(landed[e.answerId]);
  if (!e.admitted) return normalizeOutcome(e.outcome);
  return e.outcome !== undefined ? normalizeOutcome(e.outcome) : undefined;
}

/**
 * "N of M updated" while running, "applied to N of M" after. `applied` counts APPLIED outcomes as
 * they land (`admitted` is only the ceiling). `notApplied` is every settled card that did not take it.
 */
export function canvasProgress(
  entries: readonly CanvasAdmissionEntry[],
  landed: Readonly<Record<string, string>>,
): { updated: number; applied: number; of: number; notApplied: string[] } {
  let updated = 0;
  let applied = 0;
  const notApplied: string[] = [];
  for (const e of entries) {
    const o = outcomeOf(e, landed);
    if (o === undefined) continue;
    updated++;
    if (o === "applied") applied++;
    else notApplied.push(e.answerId);
  }
  return { updated, applied, of: entries.length, notApplied };
}

/** What one card shows of the canvas's set settings. */
export interface CanvasCardView {
  /** The card's own param key -> the canvas value it holds, read-only. */
  fromCanvas: Record<string, { label: string; valueLabel: string }>;
  /** Labels of set settings this card does not declare. */
  notUsed: string[];
}

export function canvasCardView(
  answerId: string,
  globals: readonly GlobalSetting[],
  set: readonly CanvasSetting[],
  controlsByAnswer: Readonly<Record<string, AnswerControls | undefined>>,
): CanvasCardView {
  const view: CanvasCardView = { fromCanvas: {}, notUsed: [] };
  for (const g of globals) {
    const s = set.find((x) => x.referent === g.referent && x.kind === g.kind);
    if (!s) continue;
    const m = g.members.find((x) => x.answerId === answerId);
    if (m) view.fromCanvas[m.param] = { label: settingLabel(g), valueLabel: valueLabel(g, controlsByAnswer, s.value) };
    else view.notUsed.push(settingLabel(g));
  }
  return view;
}

/**
 * The newest answer of a card's chain on THIS canvas: the newest re-run (`rerunOf` new -> of) whose
 * `canvasIdOf` is the canvas, followed from `baseId`; `baseId` itself when none. Insertion order
 * decides between two re-runs of one answer. (`accepted_at` ordering waits for the projection column.)
 */
export function canvasHead(baseId: string, canvasId: string, canvasIdOf: Readonly<Record<string, string>>, rerunOf: Readonly<Record<string, string>>): string {
  let id = baseId;
  const guard = new Set<string>([id]);
  for (;;) {
    let next: string | undefined;
    for (const [newId, c] of Object.entries(canvasIdOf)) if (c === canvasId && rerunOf[newId] === id) next = newId;
    if (next === undefined || guard.has(next)) return id;
    guard.add(next);
    id = next;
  }
}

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

/**
 * The warnings a choice carries: `warnings`, a list of `{dmc, warning, text}` (invincible-agent #605).
 * `dmc` is the data module it was read from, `warning` the label printed there (may be null), `text`
 * the words.
 *
 * FOUR ANSWERS, kept apart because a reader acts on the difference:
 *   - no key        nothing is claimed, nothing is drawn;
 *   - `null`        the source was not asked;
 *   - `[]`          the source that was read lists none, which is not "none apply";
 *   - a list        every entry is drawn whole.
 * An entry that cannot be read is counted and said. Dropping one would hide a warning.
 *
 * Read off any list of choices; no workflow, kind or verb is named here (config names the case).
 */
export interface ServedWarning {
  dmc: string | null;
  label: string | null;
  text: string;
  /** The choices that carry it, by label, in the order served. */
  on: string[];
}

export interface WarningsRead {
  warnings: ServedWarning[];
  /** Entries, or whole values, that could not be read. */
  unreadable: number;
  /** Labels of the choices whose value is null. */
  notAsked: string[];
  /** Labels of the choices whose list is empty. */
  noneListed: string[];
  /** How many choices there are, so "on every one" can be told from "on some". */
  choices: number;
}

export interface WarningChoice {
  label: string;
  data: object;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

function readEntry(v: unknown): Omit<ServedWarning, "on"> | null {
  if (!isObj(v)) return null;
  const words = text(v.text);
  return words === null ? null : { dmc: text(v.dmc), label: text(v.warning), text: words };
}

/** True when the block draws ALL of this value, so a field list need not repeat it. */
export const warningsFullyRead = (v: unknown): boolean =>
  v === null || (Array.isArray(v) && v.every((e) => readEntry(e) !== null));

/** Null when no choice carries the key. */
export function readServedWarnings(choices: WarningChoice[]): WarningsRead | null {
  const out: WarningsRead = { warnings: [], unreadable: 0, notAsked: [], noneListed: [], choices: choices.length };
  const at = new Map<string, ServedWarning>();
  let carried = false;
  for (const { label, data } of choices) {
    if (!Object.hasOwn(data, "warnings")) continue;
    carried = true;
    const v = (data as Record<string, unknown>).warnings;
    if (v === null) out.notAsked.push(label);
    else if (!Array.isArray(v)) out.unreadable += 1;
    else if (v.length === 0) out.noneListed.push(label);
    else {
      for (const raw of v) {
        const entry = readEntry(raw);
        if (entry === null) {
          out.unreadable += 1;
          continue;
        }
        // Same module, label and words is the same warning; two modules with the same words are two.
        const key = JSON.stringify([entry.dmc, entry.label, entry.text]);
        const seen = at.get(key);
        if (!seen) {
          const w = { ...entry, on: [label] };
          at.set(key, w);
          out.warnings.push(w);
        } else if (!seen.on.includes(label)) seen.on.push(label);
      }
    }
  }
  return carried ? out : null;
}

/** A task row's `payload.options`, as choices. Anything else is none. */
export function warningChoicesOf(payload: unknown): WarningChoice[] {
  if (!isObj(payload) || !Array.isArray(payload.options)) return [];
  return payload.options.filter(isObj).map((o) => ({ label: text(o.label) ?? text(o.verb) ?? "", data: o }));
}

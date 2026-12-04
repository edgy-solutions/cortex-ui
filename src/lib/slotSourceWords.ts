/**
 * WHERE A SETTING CAME FROM, in the reader's words.
 *
 * `resolved_intent.bound_slot_sources[slot].source` is the producer's own token for how an
 * accepted slot got its value (`iagent_pure/slot_acceptance.py` `accept_slots`). The set is
 * OPEN: a `default` or `canvas` source will arrive later. So only the four known tokens are
 * translated; anything else is drawn verbatim as plain text and flagged `known: false`.
 * Never reworded, never guessed at.
 */
export const SLOT_SOURCE_WORDS: Readonly<Record<string, string>> = {
  picked: "you picked it",
  spoken: "you answered when asked",
  filled: "read from your question",
  supplied: "sent with the request",
  default: "default",
};

/**
 * `null` means ABSENT: nothing was recorded, which is not the same as a source nobody knows.
 * A non-string or empty value is not a source token, so it reads as absent too.
 */
export function slotSourceWords(raw: unknown): { text: string; known: boolean } | null {
  if (typeof raw !== "string" || raw === "") return null;
  if (Object.prototype.hasOwnProperty.call(SLOT_SOURCE_WORDS, raw)) {
    return { text: SLOT_SOURCE_WORDS[raw], known: true };
  }
  return { text: raw, known: false };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The raw `source` for one slot, or `undefined` when `bound_slot_sources` is absent, not an
 * object, or has no entry (or no `source`) for that slot.
 */
export function boundSlotSource(resolvedIntent: unknown, slot: string): unknown {
  if (!isRecord(resolvedIntent)) return undefined;
  const all = resolvedIntent.bound_slot_sources;
  if (!isRecord(all) || !Object.prototype.hasOwnProperty.call(all, slot)) return undefined;
  const entry = all[slot];
  return isRecord(entry) ? entry.source : undefined;
}

/**
 * The raw source for one interpretation row. A `settings` entry WINS and never falls back to
 * `bound_slot_sources`, even when its own source is `""` or missing: the two would otherwise
 * be able to disagree about one slot. Structural type, so this module imports nothing.
 */
export function rowSource(
  resolvedIntent: unknown,
  row: { slot: string; setting?: Record<string, unknown> },
): unknown {
  if (row.setting) return row.setting.source;
  return boundSlotSource(resolvedIntent, row.slot);
}

/**
 * COMPOSED. The server serves no canvas settings route yet (17.8.1 names are PROPOSED), so the SERVED
 * body B and the `controls` block are composed here from #666 sections 9.3, 17 and 17.8.1.
 *
 * Referents, params, kinds and values are INVENTED (`urn:x:A`, `alpha`, `a1`, ...) so no expectation
 * can be satisfied by a real program, measure or period name. The helpers return the RAW wire
 * (snake_case), which the readers under test coerce.
 */
import { readControls, type AnswerControls } from "@/lib/answerControls";

export const REF_A = "urn:x:A";
export const REF_B = "urn:x:B";

type Raw = Record<string, unknown>;

/** A served setting, raw. Defaults: set to `a1` of `a1`/`a2`/`a3`, labelled. */
export function servedSetting(partial: Raw = {}): Raw {
  return {
    referent: REF_A,
    kind: "one",
    label: "Alpha",
    value: "a1",
    value_label: "Alpha one",
    offered: [
      { value: "a1", label: "Alpha one" },
      { value: "a2", label: "Alpha two" },
      { value: "a3", label: "Alpha three" },
    ],
    ...partial,
  };
}

/** A served card entry, raw. Defaults: an affected-by-parameter card that finished `applied`. */
export function servedCard(partial: Raw = {}): Raw {
  const item = (partial.item_id as string | undefined) ?? "i1";
  return {
    item_id: item,
    head: `${item}-head`,
    pending: null,
    deadline_ms: null,
    applied_as: "parameter",
    landed_on: "alpha",
    outcome: "applied",
    reason: "",
    trace_id: "",
    ...partial,
  };
}

/** Body B, raw. */
export function servedState(partial: Raw = {}): Raw {
  return { setting_version: 1, settings: [servedSetting()], cards: [servedCard()], ...partial };
}

/** A `controls` block as `readControls` returns it, with the given params and dimensions. */
export function controlsWith(a: { params?: Raw[]; dimensions?: Raw[]; of?: string }): AnswerControls {
  return readControls({
    of: a.of ?? "x",
    measure: "verb-x",
    measure_version: "1.0",
    params: (a.params ?? []).map((p) => ({ kind: "one", ...p })),
    dimensions: a.dimensions ?? [],
    rerun: "allowed",
  })!;
}

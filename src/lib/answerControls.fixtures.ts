/**
 * COMPOSED. The server serves no `controls` yet (invincible-agent f41a260c). Shapes from #666 §9.3.
 * Replace with a reduced capture once a release serves them.
 *
 * Names and values are INVENTED (`p_one`, `v-a`, ...) so no expectation can be satisfied by a real
 * program or period name. The one exception is `SECTION_9_3_OWN_EXAMPLE`.
 */

/** One select param, one search param, and one text-drawn `many` whose list `value_label` has a null. */
export const MAIN = {
  of: "ans-a",
  measure: "verb-x",
  measure_version: "1.0",
  params: [
    {
      name: "p_one", label: "Param one", kind: "one", required: true, value: "v-a", value_label: "Value A", source: "spoken",
      options: [{ value: "v-a", label: "Value A" }, { value: "v-b", label: "Value B" }, { value: "v-c", label: "Value C" }],
    },
    { name: "p_search", label: "Param search", kind: "one", value: "s-1", value_label: "Searched one", source: "default", search: true },
    { name: "p_many", label: "Param many", kind: "many", value: ["m-1", "m-2", "m-3"], value_label: ["Many one", null, "Many three"], source: "default" },
  ],
  rerun: "allowed",
};
/** The names `MAIN` draws as a control, in order. */
export const MAIN_CONTROL_NAMES = ["p_one", "p_search"];

/** A served value that is not among the options. */
export const NOT_IN_OPTIONS = {
  of: "ans-a", measure: "verb-x", measure_version: "1.0", rerun: "allowed",
  params: [{ name: "p_one", label: "Param one", kind: "one", value: "v-gone", options: [{ value: "v-a", label: "Value A" }, { value: "v-b", label: "Value B" }] }],
};

/** `rerun` is a sentence, not "allowed". */
export const RERUN_SENTENCE = { ...MAIN, rerun: "The measure changed since this answer." };

/** A valid empty block. */
export const EMPTY_PARAMS = { of: "ans-a", measure: "verb-x", measure_version: "1.0", params: [], rerun: "allowed" };

/** Both `options` and `search`: drawn as text. */
export const BOTH = {
  of: "ans-a", measure: "verb-x", measure_version: "1.0", rerun: "allowed",
  params: [{ name: "p_both", label: "Param both", kind: "one", value: "v-a", options: [{ value: "v-a", label: "Value A" }], search: true }],
};

/** An option whose value is a number: cortex never turns it into a decimal string. */
export const NUMBER_OPTION = {
  of: "ans-a", measure: "verb-x", measure_version: "1.0", rerun: "allowed",
  params: [{ name: "p_num", label: "Param number", kind: "one", value: "7", options: [{ value: 7, label: "Seven" }, { value: "8", label: "Eight" }] }],
};

/** A kind cortex does not know. */
export const UNKNOWN_KIND = {
  of: "ans-a", measure: "verb-x", measure_version: "1.0", rerun: "allowed",
  params: [{ name: "p_zoom", label: "Param zoom", kind: "zoom", value: "v-a", options: [{ value: "v-a", label: "Value A" }] }],
};

/** §9.3's own example, verbatim. */
export const SECTION_9_3_OWN_EXAMPLE = {
  of: "<id>",
  measure: "<verb>",
  measure_version: "<method.version>",
  params: [
    {
      name: "period", label: "Period", kind: "one", required: true, value: "FY26-Q3", value_label: "FY26 Q3", source: "spoken",
      options: [{ value: "FY26-Q3", label: "FY26 Q3" }],
    },
    { name: "org", label: "Organisation", kind: "filter", value: [], source: "default", search: true },
  ],
  rerun: "allowed",
};

/**
 * The data of a re-run's `final_payload` event (it precedes `stream_end`; there is no new event).
 * Composed: ids invented.
 */
export const FINAL_PAYLOAD_APPLIED = { id: "ans-new", rerun_of: "ans-a", outcome: "applied" };
export const FINAL_PAYLOAD_REFUSED = { id: "ans-new", rerun_of: "ans-a", outcome: "value_refused" };

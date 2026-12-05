/**
 * COMPOSED. The server serves no canvas settings route yet (names PROPOSED by Lane 1, step 5), and
 * `resolved_intent.settings` / `controls` are composed here from #666 sections 9.3 and 17.
 *
 * Referents, params, kinds and values are INVENTED (`urn:test:class/A`, `alpha`, `a1`, ...) so no
 * expectation can be satisfied by a real program, measure or period name. The same invented param
 * NAME is used for different referents on purpose (c1 / c3), to prove names play no part.
 */

export const REF_A = "urn:test:class/A";
export const REF_B = "urn:test:class/B";

export interface ParamSpec {
  name: string;
  /** A full-URI string as served today; `{class: ...}` and the non-class forms are the page's terms. */
  referent?: unknown;
  kind?: string;
  label?: string;
  value?: string;
  /** Option values; each is labelled from `labels` or "Label <value>". */
  options?: string[];
  labels?: Record<string, string>;
  search?: boolean;
}

export function card(id: string, specs: ParamSpec[]) {
  const settings: Record<string, unknown> = {};
  const params = specs.map((p) => {
    const label = p.label ?? `Label ${p.name}`;
    const value = p.value ?? p.options?.[0] ?? "";
    const valueLabel = p.labels?.[value] ?? `Label ${value}`;
    settings[p.name] = { ...(p.referent !== undefined ? { referent: p.referent } : {}), kind: p.kind ?? "one", label, value, value_label: valueLabel };
    return {
      name: p.name, label, kind: p.kind ?? "one", value, value_label: valueLabel, source: "spoken",
      ...(p.search ? { search: true } : { options: (p.options ?? []).map((o) => ({ value: o, label: p.labels?.[o] ?? `Label ${o}` })) }),
    };
  });
  const artifact = {
    id, status: "complete", question_text: `question ${id}`, summary: "", routing: undefined,
    rendered_output: { components: [] }, resolved_intent: { settings }, created_at: 1, watermark: 0,
  };
  const controls = { of: id, measure: "verb-x", measure_version: "1.0", params, rerun: "allowed" };
  return { id, artifact, controls };
}

const L = { a1: "Alpha one", a2: "Alpha two", a3: "Alpha three", a4: "Alpha four" };

/** c1 and c2 share (A, one) under DIFFERENT names; c6 is a third member. Options intersect to a2, a3. */
export const c1 = () => card("c1", [{ name: "alpha", referent: REF_A, label: "Alpha", options: ["a1", "a2", "a3"], labels: L }]);
export const c2 = () => card("c2", [{ name: "beta", referent: REF_A, label: "Beta", options: ["a2", "a3", "a4"], labels: { ...L, a2: "Beta two" } }]);
export const c6 = () => card("c6", [{ name: "zeta", referent: REF_A, options: ["a2", "a3"], labels: L }]);
/** Same param NAME as c1, a different referent: never a member of (A, one). */
export const c3 = () => card("c3", [{ name: "alpha", referent: REF_B, options: ["a1", "a2"], labels: L }]);
/** No referent: never global. */
export const c4 = () => card("c4", [{ name: "gamma", options: ["a1", "a2"], labels: L }]);
/** Two params of (A, one): not a member. */
export const c5 = () => card("c5", [
  { name: "delta", referent: REF_A, options: ["a2", "a3"], labels: L },
  { name: "epsilon", referent: REF_A, options: ["a2", "a3"], labels: L },
]);
/** Same referent, a different kind: its own group. */
export const cMany = (id: string) => card(id, [{ name: "mm", referent: REF_A, kind: "many", options: ["a1", "a2"], labels: L }]);
/** Draws (A, one) as a search. */
export const cSearch = () => card("c7", [{ name: "sss", referent: REF_A, search: true, value: "a2" }]);
/** Options disjoint from c1's. */
export const cDisjoint = () => card("c8", [{ name: "ddd", referent: REF_A, options: ["z8", "z9"] }]);
/** Declares nothing the canvas sets. */
export const cOther = () => card("c9", [{ name: "other", referent: "urn:test:class/Z", options: ["a1", "a2"], labels: L }]);

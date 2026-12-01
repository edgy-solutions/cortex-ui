/**
 * WATERFALL's DECLARED ROW — cortex-PROPOSED.
 *
 * The producer's tuple landed with invincible-agent #584 (release 0.4.94): payload key `rows`, then
 * walk, value_label, render, verdict, data_provenance. The same five as `passthrough`, read there at
 * 8c63f83a. It is not at the sibling pin, so this is not yet in `projectedTupleParity.test.ts` or
 * `projectedPopulation.testkit.ts`, which compare against the producer's source at that pin.
 * `walk` is the walk's start and end totals (#552).
 */
export const WATERFALL_ROW = {
  archetype: "WATERFALL",
  payload_key: "rows",
  passthrough: ["value_label", "render", "verdict", "data_provenance", "walk"],
} as const;

/**
 * WATERFALL's DECLARED ROW — cortex-PROPOSED.
 *
 * The producer's tuple landed with invincible-agent #584 (release 0.4.94): payload key `rows`, then
 * walk, value_label, render, verdict, data_provenance; `limits` and `drill_unavailable` followed
 * (ac41de18). From the 0.4.103 pin (8ea4abf8) this copy is in the producer's order and is mirrored by
 * `projectedTupleParity.test.ts`; `projectedPopulation.testkit.ts` walks the archetype. The last two
 * are declared, not yet read.
 * `walk` is the walk's start and end totals (#552).
 */
export const WATERFALL_ROW = {
  archetype: "WATERFALL",
  payload_key: "rows",
  passthrough: ["walk", "value_label", "render", "verdict", "data_provenance", "limits", "drill_unavailable"],
} as const;

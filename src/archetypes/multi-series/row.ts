/**
 * ADR-0055's DECLARED ROW — cortex's copy of the backend half of the package.
 *
 * Mirrors `_PROJECTED_ARCHETYPES["MULTI_SERIES"]` in `agent_fleet/presentation_agent/main.py`
 * (`("rows", ("series", "reference", "verdict", "value_label", "scope_label", "data_provenance"))`):
 * copied verbatim, in order, and mirrored against the producer source by `projectedTupleParity.test.ts`.
 *
 * `data_provenance` joined the tuple at invincible-agent e77883aa (0.4.82). It is passed through and
 * drawn since the architect's 2026-11-23 order, verbatim (`ServedProvenance`). The passthrough tuple mirrors the producer and is unchanged.
 *
 * `valid_as_of`/`state_version` are in neither this row nor `reads`: the producer carries that
 * pair "for every archetype" outside any per-archetype tuple, so the dispatch passes them
 * explicitly (same as CONTRIBUTION_RANKING).
 *
 * `limits` and `drill_unavailable` were appended upstream (ac41de18, 2026-12-01) and are mirrored with the
 * 0.4.103 pin: declared, not yet read.
 */
export const MULTI_SERIES_ROW = {
  archetype: "MULTI_SERIES",
  payload_key: "rows",
  passthrough: [
    "series",
    "reference",
    "verdict",
    "value_label",
    "scope_label",
    "data_provenance",
    "limits",
    "drill_unavailable",
  ],
} as const;

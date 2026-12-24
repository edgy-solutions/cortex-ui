/**
 * ADR-0055's DECLARED ROW — cortex's copy of the backend half of the package.
 *
 * Mirrors `_PROJECTED_ARCHETYPES["SOURCE_LEDGER"]` in `agent_fleet/presentation_agent/main.py`
 * (`("rows", ("summary",))`, invincible-agent `06f6ba720a0d2061bbdb181ea5cca2fed3ee6c6f`): copied
 * verbatim, in order, and mirrored against the producer source by `projectedTupleParity.test.ts`.
 */
export const SOURCE_LEDGER_ROW = {
  archetype: "SOURCE_LEDGER",
  payload_key: "rows",
  passthrough: ["summary"],
} as const;

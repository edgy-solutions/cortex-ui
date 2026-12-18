import { isFeatureEnabled } from "@/lib/featureFlags";

/**
 * Two keys the finance engine puts beside an amount (invincible-agent #590, #601, #610):
 * `row_count`, how many rows the amount was made from, and `drill`, an opaque token that stands for
 * those rows. The token means nothing to a reader, so no surface prints it (architect 2026-11-30:
 * "Hide drill everywhere it appears ... Show row_count labelled").
 *
 * The rule is the KEY, at any depth: they arrive on an edge, a sink member, a ranked row, a walk's
 * two totals and inside a series point's `evidence`, and a rule per place would miss the next one.
 */
const OPAQUE_KEYS: ReadonlySet<string> = new Set(["drill"]);

/**
 * DIAGNOSTIC keys (architect 2026-12-16 and 12-17, via Chris): an engine's `execution_trace` ("the
 * internal reasoning logs or trajectory of the agent", invincible-agent `contracts.baml`) reached the
 * person as a table row under engine E's answers (B1, B2 on 0.4.102). These keys are kept for a debug
 * view only: drawn when the `debugTrace` flag is on (a deployment's VITE_FEATURES, or one browser's
 * `cortex.debugTrace`), and hidden from every other render. The rule is the KEY at any depth, as for
 * `drill`, so every surface that filters through this module hides it.
 *
 * The set is the producer's diagnostic field names, censused across every BAML file at 8687b96f:
 * `execution_trace` (AgentResponse, GraphExpertResponse, KnowledgeResponse) and `reasoning` (eight
 * classes, described as "for observability and debugging" and "why you routed it this way"; the
 * ontology service's `/plan` serves it). Nothing else there is described as diagnostic. Its
 * neighbours stay visible: `reason` is a refusal's reason, drawn on purpose; `rationale` is what a
 * person typed; `extracted_metrics` are domain values.
 *
 * Cortex has no per-user admin signal. An admin-only view needs the server to say who is one; until
 * then the flag is the debug view. `noDiagnosticFields.test.tsx` holds it.
 */
const DIAGNOSTIC_KEYS: ReadonlySet<string> = new Set(["execution_trace", "reasoning"]);

export const ROW_COUNT_KEY = "row_count";
export const ROW_COUNT_LABEL = "Row count";

export const isOpaqueKey = (key: string): boolean =>
  OPAQUE_KEYS.has(key) || (DIAGNOSTIC_KEYS.has(key) && !isFeatureEnabled("debugTrace"));

/** An object's keys, less the opaque (and, outside the debug view, diagnostic) ones, in its own order. */
export const visibleKeys = (o: object): string[] => Object.keys(o).filter((k) => !isOpaqueKey(k));

/** The key as drawn. Every other key is the producer's own name, unchanged (ADR-0045). */
export const keyLabel = (key: string): string => (key === ROW_COUNT_KEY ? ROW_COUNT_LABEL : key);

/** A whole number from 0, else undefined. A served 0 is a count. */
export const readRowCount = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;

export const rowCountText = (n: number): string => `${ROW_COUNT_LABEL}: ${n}`;

/** The value with every opaque key removed, at any depth. For a value printed whole. */
export function withoutOpaque(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutOpaque);
  if (typeof v !== "object" || v === null) return v;
  return Object.fromEntries(visibleKeys(v).map((k) => [k, withoutOpaque((v as Record<string, unknown>)[k])]));
}

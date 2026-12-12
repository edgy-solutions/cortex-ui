/**
 * THE CONTRACT TABLE AND THE STRUCTURAL KEYS — moved here from `unconsumedFields.ts` (2026-12-11)
 * so that module can measure through `rawFields.ts` without an import cycle. Both are re-exported
 * from `unconsumedFields.ts` unchanged.
 */
import { SUPPLY_TABLE_CONTRACT } from "@/components/registry/SupplyTable.contract";
import { CANVAS_SEED_CONTRACT } from "@/components/registry/CanvasSeed.contract";
import { CHART_WIDGET_CONTRACT } from "@/components/mesh/ChartWidget.contract";
import { COMPETING_MEASURES_CONTRACT } from "@/archetypes/competing-measures/contract";
import { CONTRIBUTION_RANKING_CONTRACT } from "@/archetypes/contribution-ranking/contract";
import { DECISION_RECORD_CONTRACT } from "@/components/planning/DecisionRecord.contract";
import { DELTA_SET_CONTRACT } from "@/archetypes/delta-set/contract";
import { ELICITATION_CONTRACT } from "@/components/elicitation/Elicitation.contract";
import { FORECAST_MEASURE_CONTRACT } from "@/components/planning/ForecastMeasure.contract";
import { GROUPED_REVIEW_CONTRACT } from "@/components/GroupedReview/GroupedReviewTable.contract";
import { WARNING_CARD_CONTRACT } from "@/components/registry/WarningCard.contract";
import { INTERVAL_TIMELINE_CONTRACT } from "@/components/planning/IntervalTimeline.contract";
import { MARKDOWN_RENDERER_CONTRACT } from "@/archetypes/knowledge-document/contract";
import { MATRIX_GRID_CONTRACT } from "@/components/planning/MatrixGrid.contract";
import { MULTI_SERIES_CONTRACT } from "@/archetypes/multi-series/contract";
import { NAMED_HOLE_CONTRACT } from "@/components/registry/NamedHole.contract";
import { PERIOD_SERIES_CONTRACT } from "@/components/planning/PeriodSeries.contract";
import { PROCESS_TOPOLOGY_CONTRACT } from "@/components/registry/ProcessTopologyCard.contract";
import { SHORTFALL_GRID_CONTRACT } from "@/archetypes/shortfall-grid/contract";
import { STEP_LADDER_CONTRACT } from "@/components/planning/StepLadder.contract";
import { THRESHOLD_GRID_CONTRACT } from "@/components/planning/ThresholdGrid.contract";
import { VARIANCE_TREE_CONTRACT } from "@/archetypes/variance-tree/contract";

/** Every contract in this repo, keyed by the archetype it declares. */
export const CONTRACTS: Record<string, { archetype: string; fields?: Record<string, unknown> }> = {
  [SUPPLY_TABLE_CONTRACT.archetype]: SUPPLY_TABLE_CONTRACT,
  [CANVAS_SEED_CONTRACT.archetype]: CANVAS_SEED_CONTRACT,
  [CHART_WIDGET_CONTRACT.archetype]: CHART_WIDGET_CONTRACT,
  [COMPETING_MEASURES_CONTRACT.archetype]: COMPETING_MEASURES_CONTRACT,
  [CONTRIBUTION_RANKING_CONTRACT.archetype]: CONTRIBUTION_RANKING_CONTRACT,
  [DECISION_RECORD_CONTRACT.archetype]: DECISION_RECORD_CONTRACT,
  [DELTA_SET_CONTRACT.archetype]: DELTA_SET_CONTRACT,
  [ELICITATION_CONTRACT.archetype]: ELICITATION_CONTRACT,
  [FORECAST_MEASURE_CONTRACT.archetype]: FORECAST_MEASURE_CONTRACT,
  [GROUPED_REVIEW_CONTRACT.archetype]: GROUPED_REVIEW_CONTRACT,
  [WARNING_CARD_CONTRACT.archetype]: WARNING_CARD_CONTRACT,
  [INTERVAL_TIMELINE_CONTRACT.archetype]: INTERVAL_TIMELINE_CONTRACT,
  [MARKDOWN_RENDERER_CONTRACT.archetype]: MARKDOWN_RENDERER_CONTRACT,
  [MATRIX_GRID_CONTRACT.archetype]: MATRIX_GRID_CONTRACT,
  [MULTI_SERIES_CONTRACT.archetype]: MULTI_SERIES_CONTRACT,
  [NAMED_HOLE_CONTRACT.archetype]: NAMED_HOLE_CONTRACT,
  [PERIOD_SERIES_CONTRACT.archetype]: PERIOD_SERIES_CONTRACT,
  [PROCESS_TOPOLOGY_CONTRACT.archetype]: PROCESS_TOPOLOGY_CONTRACT,
  [SHORTFALL_GRID_CONTRACT.archetype]: SHORTFALL_GRID_CONTRACT,
  [STEP_LADDER_CONTRACT.archetype]: STEP_LADDER_CONTRACT,
  [THRESHOLD_GRID_CONTRACT.archetype]: THRESHOLD_GRID_CONTRACT,
  [VARIANCE_TREE_CONTRACT.archetype]: VARIANCE_TREE_CONTRACT,
};

/**
 * Keys that are STRUCTURAL rather than payload — present on every component and not a field
 * any archetype is expected to declare.
 *
 * `archetype` is the discriminant itself. Kept deliberately short: every name added here is a
 * key this control stops being able to report, so the list is a denylist of last resort rather
 * than a convenient place to silence noise.
 */
export const STRUCTURAL: ReadonlySet<string> = new Set([
  "archetype",
  // ADR-0041 §7: rides any component, on purpose — it is the provenance-floor label's input
  // (see ProvenanceFloorLabel / readProvenanceFloor), not a field any one archetype's contract
  // is expected to declare. Without this it would show up as "unread" on every archetype that
  // carries it, which is not a finding — it is a cross-cutting label the UI does read. Renamed
  // by the 2026-09-30 dispatch (see ingestWire.ts's header for the prior field name).
  "provenance_floor",
]);

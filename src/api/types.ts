// ── Stream Event Protocol (SSE) ─────────────────────────────────
export {
  SemanticArchetype,
  SeverityLevel,
  ChartType,
  MoodType,
} from '@platform/iagent-contracts';

// The fallback_reason vocabulary + presentation lives in lib/routing so
// the decision-path visualizer has one source of truth for the enum.
import type { FallbackReason } from '@/lib/routing';
import type { ProvenanceFloor } from '@/lib/ingestWire';
import type { SourcesProvenance } from '@/lib/sourceProvenance';
import type { Cell as GeneratedCell, Entitlements as GeneratedEntitlements } from './generated/bff';

import type {
  DashboardUI,
  TopologyUI,
  HazardUI,
  MetricUI,
  DocumentUI,
  ChartUI,
  DigitalTwinUI,
  UIEntity,
  UIRelation,
  AnomalyNode
} from '@platform/iagent-contracts';

export type {
  DashboardUI,
  TopologyUI,
  HazardUI,
  MetricUI,
  DocumentUI,
  ChartUI,
  DigitalTwinUI,
  UIEntity,
  UIRelation,
  AnomalyNode
};

export type SemanticUIContainer = TopologyUI | HazardUI | MetricUI | DocumentUI | ChartUI | DigitalTwinUI;

/**
 * Pipeline stage IDs — the 5 stable kinds the routing substrate produces.
 * These are NOT synthesized; each one corresponds to a real pipeline call
 * (/plan, /resolve, /find_compatible_verbs, /classify_predicate, engine
 * dispatch, final composition). The architect's governing rule for the
 * grounding panel: surface what the pipeline did, never invent a narrative.
 *
 * Used as the stable identity for upsert-by-kind in the thinking-step
 * store dispatch — fixes the "Agent reasoning time 10s/20s/30s" duplicate
 * accumulation bug where each heartbeat appended a new step instead of
 * updating the existing one.
 */
export type PipelineStageKind =
  | "understanding"   // /plan: extract concepts, persona
  | "locating"        // /resolve: subject class resolution
  | "choosing_action" // /find_compatible_verbs + /classify_predicate
  | "retrieving"      // engine dispatch (Engine W/E/A/etc.)
  | "composing";      // final answer composition

export const PIPELINE_STAGES: readonly {
  kind: PipelineStageKind;
  label: string;
}[] = [
  { kind: "understanding",   label: "Understanding your question" },
  { kind: "locating",        label: "Locating the subject" },
  { kind: "choosing_action", label: "Choosing how to answer" },
  { kind: "retrieving",      label: "Retrieving evidence" },
  { kind: "composing",       label: "Composing the answer" },
];

/**
 * RouteDecision — the structured payload that drives the right-HUD's
 * Routing Decision card. Every field is a projection of a real pipeline
 * response, NEVER synthesized:
 *   about        ← /resolve (subject_uri + confidence + label)
 *   action       ← /classify_predicate (verb_iri + confidence +
 *                  classify_called from Contract A) + compat-walk hops
 *   handled_by   ← the verb edge's `provider` and `endpoint_url`
 *
 * Confidence is the raw float as the pipeline reported it. The UI
 * projects to a bucket for readability; the float is preserved for
 * hover/inspection. Per architect's ruling 2026-06-21: do NOT hide
 * low confidence behind euphemism — show "low confidence — system
 * wasn't sure; you may want to rephrase". Hiding it manufactures
 * confidence the pipeline did not have.
 */
export interface RouteDecision {
  about: {
    label: string;          // human-readable subject class label (NOT the URI)
    uri: string;            // the actual OntologyClass URI
    confidence: number;     // raw 0..1 from /resolve
    /** Instance-resolution provenance (if any), straight from /resolve */
    instance_resolved?: boolean;
    instance_identifier?: string;
    /** Friendly label of the resolved instance (e.g. "Customer 360") —
     *  the specific thing, vs `label` which is the class ("Dashboard").
     *  Present when an instance resolved; empty for set/type-level
     *  queries. The answer summary leads with this when available. */
    instance_label?: string;
  };
  action: {
    label: string;          // human-readable verb label (e.g. "Search technical manuals")
    iri: string;            // mesh:retrieveKnowledge etc.
    confidence: number;     // raw 0..1 from /classify_predicate
    classify_called: boolean; // Contract A invariant
    /** Number of candidate verbs the compat-walk surfaced (N=1 is the
        Contract A N=1 confirmation case). */
    candidate_count: number;
    /** OUTPUT-side persona of the verb edge (e.g. "TECH_WRITER",
     *  "DATA_STEWARD", "AUDITOR"). Source: `owner_persona` property on
     *  the (input)-[verb]->(output) edge in Neo4j. This is the substrate
     *  persona — "which type of expert produced this answer" — NOT the
     *  caller-identity persona (which is a separate future ADR; see
     *  [[pingsso-claim-gap]] in iagent-mesh-sdk memory). Surfacing it
     *  in the UI gives an attribution chip on the Routing Decision
     *  card; the user can see who in the system "owns" this kind of
     *  answer. Never conflate with caller-identity persona. */
    owner_persona?: string;
  };
  handled_by: {
    engine_name: string;    // "Engine W" / "Engine E" / "Engine A" / etc.
    provider: string;       // provider field from the verb edge
    endpoint_url?: string;  // the actual HTTP endpoint
  };

  /**
   * Decision-path visualizer (Part 1) fields. The gateway projection emits
   * these; older projections may omit them (all optional for backward
   * compat). "Render only what was captured" — the UI renders these when
   * present, and honestly shows nothing extra when absent.
   */
  /** The supervisor's authoritative status: "matched" | "no_match" |
   *  "infra_error". */
  route_status?: string;
  /** True when routing fell to the Engine A generalist instead of a
   *  specialist. When true, `fallback_reason` carries WHY. */
  fallback?: boolean;
  /** The STRUCTURED closed-enum reason (Part 0). Passed through verbatim
   *  from the supervisor — see src/lib/routing.ts for presentation. */
  fallback_reason?: FallbackReason;
  /** The resolver candidate pool — winner AND the losers it beat, each
   *  with a score. Rendered losers-first-class so "why did nothing win"
   *  (or "what did the winner beat") is visible, not just the winner. */
  candidates?: SubjectCandidate[];

  /**
   * WHAT AN ELIGIBILITY GATE REMOVED, and which gate removed it.
   *
   * THE FAILURE THIS EXISTS TO MAKE VISIBLE. `candidates` is what SURVIVED. Every gate —
   * domain, arity, argument-fit, permission, the productive-option gate — can delete the only
   * verb that fits, and the record afterwards shows only the survivors. So an abstention on a
   * pool of one reads as "the classifier was not sure" when the truth is "the gate deleted the
   * answer before the classifier saw it". Those need different remedies and the record could
   * not tell them apart.
   *
   * The three fields are the producer's, read verbatim and never interpreted: this surface has
   * no vocabulary of gates and must not acquire one, or the next gate anyone adds renders as
   * an unknown token instead of inheriting the trace.
   */
  excluded?: ExcludedCandidate[];

  /** Acting-persona provenance — the CALLER persona + domain this decision
   *  was computed under. Persona-driven routing means the same query can
   *  pick different verbs under different personas; this is the premise
   *  that makes such a divergence self-explaining. DISTINCT from
   *  action.owner_persona (the answerer-side "voice"). */
  acting?: { persona?: string | null; domains?: string[] };
}

/**
 * SubjectCandidate — one entry in the resolver's candidate pool, captured
 * by the supervisor (subject_candidates) with its score. The winner is the
 * one whose `uri` equals RouteDecision.about.uri; the rest are the losers,
 * rendered first-class with their scores so the contest is visible.
 */
/**
 * ExcludedCandidate — one verb an eligibility gate removed, with the gate that removed it and
 * the reason it gave. A silent removal is indistinguishable from "there was never an answer".
 */
/**
 * What a reader answered an ask with, in the terms they saw it in.
 *
 * `label` is what was on the button or in the box; `value` is the id it stood for, and is
 * empty for typed words because no resolver has run on them yet. The pair is exactly what the
 * ask card locks to, and the in-flight card shows the same thing at the other end.
 */
export interface AnsweredWith {
  slot: string;
  label: string;
  value: string;
}

export interface ExcludedCandidate {
  /** The verb removed — an IRI or a label, whichever the producer captured. */
  verb: string;
  /** WHICH gate removed it: "arity", "domain", "argument-fit", "permission", … */
  gate: string;
  /** WHY, in the gate's own words. Rendered verbatim; this surface does not paraphrase. */
  reason: string;
}

export interface SubjectCandidate {
  uri: string;
  label?: string;
  score?: number;
}

/**
 * Source — one citation from the engine that produced the answer.
 * Mirrors the architect's discipline: snippet is matched-chunk text
 * (what the retriever saw), NOT an LLM-summary (synthesis = theater).
 */
export interface Source {
  // "graph" is what ontology_service/notice_parts.py emits (one per affected part).
  type: "document" | "graph_node" | "catalog_asset" | "graph";
  label: string;        // human-readable identifier
  uri: string;          // canonical identifier
  relevance?: number;   // 0..1 if the engine reports it
  snippet?: string;     // first ~120 chars of matched-chunk text
  open_url?: string;    // deep link to viewer (S3 URL / DataHub URL / etc.)

  /**
   * Notice-parts extras. The gateway's _project_sources keeps ("matched_for", "provenance",
   * "obtained_via", "ingest_id", "dropped_by", "promoted_by") beyond the base fields; `mpn`
   * (and `notice_id`) are NOT in that list, so `mpn` MAY BE ABSENT on the wire.
   * Never derive it from the label.
   */
  mpn?: string;
  obtained_via?: string | null;
  ingest_id?: string | null;
  dropped_by?: string | null;
  promoted_by?: string | null;

  /**
   * Access-decision provenance per ADR-0025.
   *
   * RESERVED SLOT: null today (no retrieval enforces access control
   * yet per ADR-0025 §Non-goals). Shaped to hold the Topaz decision's
   * record when enforcement lands. Capture-or-lose-forever applies at
   * decision time per `[[verify-subtle-acceptance-by-inspection]]`;
   * reserving the slot now means the enforcement session doesn't
   * need a second migration through writer + Neo4j + projector +
   * Postgres + Electric + cortex-ui Source.
   *
   * Field meanings (the documented shape):
   *   outcome              — allow / deny / filter. A `"deny"` decision
   *                          implies the source is NOT in CITES (its
   *                          record exists for audit of why a
   *                          candidate was excluded). A `"filter"`
   *                          decision means the source IS in CITES
   *                          but with CLS/RLS applied.
   *   policy_version       — the Topaz policy bundle version the
   *                          decision was made under. Required because
   *                          policy changes; a v1.3.2 decision may
   *                          not reproduce under v1.4.0.
   *   attributes_considered — KEYS (not values) of subject/resource/
   *                          environment attributes the policy
   *                          consulted. Values may be sensitive;
   *                          the audit question is "what was
   *                          consulted," not "what was the value."
   *   filters_applied      — column-level redaction set + row-filter
   *                          expression Topaz returned. Mirrors the
   *                          mock Rego at topaz-configmap.yaml's
   *                          `allowed_columns` / `row_filters` shape.
   *   decided_at           — epoch milliseconds of the decision moment.
   *                          Required because environment attributes
   *                          (time-of-day) and policy version are
   *                          time-bound.
   *
   * INTERIM under `[[coupled-interim-mechanisms-retire-together]]` —
   * the Restate+topic successor's durable handler subsumes this
   * slot's crash-resumability; the slot's CONTENT survives, only
   * its WRITE PATH changes.
   */
  access_decision?: {
    outcome: "allow" | "deny" | "filter";
    policy_version: string;
    attributes_considered: {
      subject: string[];      // attribute keys, not values
      resource: string[];
      environment: string[];
    };
    filters_applied?: {
      columns_redacted?: string[];
      rows_filtered_by?: string;
    };
    decided_at: number;       // epoch ms
  } | null;
}

/**
 * GraphTraceNode — a step in the (S, P) compat-walk from /find_compatible_verbs.
 * The visualization shows the actual subClassOf walk + the resolved verb edge,
 * because that walk IS the proof the system is substrate-grounded.
 */
export interface GraphTraceNode {
  uri: string;
  label: string;
  role: "resolved_subject" | "ancestor_class" | "verb_target" | "output_class" | "alternate_verb";
  /** Number of subClassOf hops from the resolved subject. 0 = subject itself. null = no distance:
   *  a universal referent is not on the subject's class chain. Never read null as 0. */
  hops?: number | null;
  /** Verb name if this node is reached via a verb edge (not subClassOf). */
  via_verb?: string;
  /** Per-alternate semantic score (Weaviate hybrid query→verb match), on
   *  alternate_verb nodes — lets the decision-path map sort + label the
   *  alternate fan instead of anonymous dashed lines. */
  score?: number;
}

/**
 * Decision-subgraph MAP — the base layer (POST /decision_subgraph). A
 * BOUNDED live Neo4j read of the decision's neighborhood, diffed on the
 * frontend against the captured decision. `available=false` is the
 * COULDN'T-CHECK state (live read failed) — the map must render
 * "captured-only, cannot verify what changed", never an empty-looking map.
 */
export interface DecisionSubgraphRequest {
  class_uris: string[];
  verb_iris?: string[];
  subject_uri?: string;
}


/** Parsed stream event types — Option A clean cut (2026-06-22).
 *
 *  The old `status` variant (action: "think" | "found" | "error" | "plan"
 *  with free-text labels) is REMOVED in this revision. Every signal now
 *  comes through a typed variant that projects real pipeline data:
 *
 *    pipeline_stage  ← Dagster step status transitions (RUNNING/SUCCESS/FAILURE)
 *                      + the gateway-level /route_intent call
 *    pipeline_error  ← typed error event (replaces action="error" status)
 *    route_decision  ← supervisor-materialized routing decision (when
 *                      that asset lands; UI tolerates absence)
 *    sources         ← engine-attached citation list (when engines emit it)
 *    graph_trace     ← supervisor-materialized compat-walk (when that
 *                      asset lands)
 *    context_update  ← ontology terms + data bindings (unchanged)
 *    chat_message    ← agent's text answer (unchanged)
 *    ui_payload /
 *      final_payload ← schema-driven semantic payload (unchanged)
 *    stream_end      ← terminator (unchanged)
 *
 *  Dagster path discipline: every pipeline_stage and pipeline_error
 *  emitted in the ONE_SHOT routing flow MUST derive from real Dagster
 *  step status (the gateway's polling loop reads it from the run's
 *  step stats / asset materializations). The gateway is not allowed
 *  to bypass Dagster to fabricate stage progress — the supervisor is
 *  the audit trail, and the events the UI sees are projections of
 *  what Dagster actually recorded.
 *
 *  The active-roster "personas summoning" decoration is GONE. It was
 *  visual flavor that didn't surface a real grounding signal; the
 *  output-side `owner_persona` lives on the verb edge instead and is
 *  surfaced as an attribution chip in the Routing Decision card.
 *  Caller-identity persona from Keycloak claims is a separate future
 *  ADR (see [[pingsso-claim-gap]]).
 */
export type StreamEvent =
  | { type: "context_update"; contextType: "ontology" | "bindings"; data: string[] }
  | { type: "chat_message"; data: { role: string; content: string } }
  | { type: "ui_payload"; payload: DashboardUI }
  | { type: "final_payload"; payload: DashboardUI }
  | { type: "stream_end" }
  // ── Typed grounding-panel events ─────────────────
  | {
      type: "pipeline_stage";
      kind: PipelineStageKind;
      status: "started" | "completed" | "failed";
      /** Optional payload that lets later phases fold in detail without
          new event types: subject_uri, verb_iri, n_candidates, etc. */
      detail?: {
        subject_uri?: string;
        verb_iri?: string;
        n_candidates?: number;
      };
      /** ms since pipeline_start; used by ThinkingCard for elapsed display. */
      elapsed_ms?: number;
    }
  | {
      /** Typed error event. Replaces the legacy action="error" status
       *  event with a structured payload. Optional `kind` lets the UI
       *  attach the error to the relevant pipeline stage (e.g. a red
       *  icon on the "retrieving" row). `retryable` is the policy hint
       *  the backend includes when known (e.g. transient HTTP 5xx vs.
       *  a verb-unfound contract-B short-circuit).  */
      type: "pipeline_error";
      kind?: PipelineStageKind;
      message: string;
      retryable?: boolean;
      /** Optional cause classification — verb_unfound, llm_timeout,
          engine_5xx, etc. — for downstream telemetry / diagnostics. */
      cause?: string;
      /** On a failed run: the step that failed, and the run's trace id (ADR-0072 8.1). */
      failed_step?: string;
      trace_id?: string;
    }
  | {
      /** How long the answer is expected to take, and when the server stops waiting (lane 74's
       *  #595). Sent once after the run is launched, and again whenever the deadline moves (queue
       *  admission, resume after a pause). All three times are ms on the server's clock, from the
       *  answer's birth. `expected_ms` is the p90 of the caller's recorded complete answers, null
       *  when too few are recorded; `deadline_ms` is null when there is no ceiling.
       *
       *  `stall_ms` (iagent #650) is a DURATION, not a time from birth: the ms without movement after
       *  which the run is ended. Null: no such bound applies. Absent: the server does not say. */
      type: "answer_timing";
      run_id: string;
      elapsed_ms: number;
      expected_ms: number | null;
      deadline_ms: number | null;
      stall_ms?: number | null;
    }
  | { type: "route_decision"; decision: RouteDecision }
  | { type: "sources"; sources: Source[]; provenance_floor?: ProvenanceFloor | null }
  | { type: "graph_trace"; nodes: GraphTraceNode[]; alternates?: GraphTraceNode[] }
  | {
      /** Bug 2 — a data-plane ACCESS DENIAL. The gateway emits this typed
       *  event when an engine's can_read gate 403s for the caller. Distinct
       *  from `pipeline_error` (this is an authorization outcome, not a
       *  fault) and from an empty result: it carries the denied asset(s) and
       *  the domain to route a HITL access-request to the right approvers. */
      type: "access_denied";
      denied_assets: string[];
      subject: string;
      domain: string;
      message: string;
    };

/**
 * Artifact — the durable, grounded answer-object per ADR-0023.
 *
 * One AnswerArtifact per answerer-output. NOT a chat-transcript-turn
 * (that's `Message` in useInterviewStore). `Message` references
 * `Artifact` by id when a turn produced one; an `Artifact` references
 * its triggering `Message` by id. They are STRUCTURALLY DISTINCT and
 * MUST stay distinct — collapsing them re-creates the same
 * concept-conflation class as the persona-conflation and the
 * canvas-overwrite the foundation closes.
 *
 * Capture-or-lose-forever applies to `valid_as_of`, `produced_for`,
 * `produced_by` (refined when routing arrives), and `derived_from_artifact_id`
 * (when applicable) — they must be set at creation. No backfill is
 * possible. The fields below are commented inline with WHY each one
 * exists, so a future implementer cannot strip them thinking they
 * are incidental.
 *
 * Phase 1 of the weekend session (mock-backed). Monday's backend work
 * wires the Neo4j+Electric projection; the Artifact type stays put.
 */
export interface Artifact {
  /** Stable identifier. Phase 1: client-side generated UID;
   *  Monday+: URN-shaped (`urn:li:answerArtifact:...`) from the backend. */
  id: string;

  /** When the artifact was created. */
  created_at: number;
  /** Last update — bumps when pending→complete or on substrate-stale mark. */
  updated_at: number;
  /**
   * How long the pipeline took to produce this answer, in milliseconds, AS THE
   * PRODUCER MEASURED IT. Optional because it is capture-or-lose-forever: rows
   * written before the producer emits it have no duration and never will, so the
   * UI must render their absence rather than a number.
   *
   * WHY A DECLARED DURATION AND NOT A DERIVED ONE. The tempting version is
   * `updated_at - created_at`, and it is wrong four ways. `updated_at` is
   * overwritten with the CLIENT clock on merge (useCanvasStore), so it records when
   * this browser last saw a row rather than when the pipeline finished. It bumps
   * again on every later update, including substrate-stale marks, so the duration
   * grows after the fact. It mixes the server clock with the client one, so the
   * difference carries unbounded skew and can come out negative. And the live path
   * and the reload path disagree — a row with no local match keeps the server value
   * while a merge overwrites it — so the same answer shows two different durations
   * depending on whether the tab happened to be open. A measurement belongs to the
   * producer. This field is read VERBATIM and never re-derived, the same rule
   * ShortfallGrid follows for `shortfall`.
   *
   * NOT the live ticker. `useLiveStages` computes an elapsed while the answer is
   * streaming and returns 0 the instant it completes — a client observation of a
   * stream, discarded at exactly the moment it would start being worth keeping.
   * This is the durable fact, and the two are allowed to disagree.
   */
  duration_ms?: number | null;

  /**
   * The producer's measured `/route_intent` time for this artifact's turn, in milliseconds. It is
   * the intent call's own time, which `duration_ms` EXCLUDES because the bundle's clock starts
   * after that call returns. Served only on an artifact whose turn ran one (a pick leg after an ask
   * card skips it, so it carries none). Read VERBATIM, never timed or derived client-side.
   */
  // PROPOSED (unratified): answer artifact carries intent_ms, the route_intent call's own time (architect 11-19: count the first intent call in the footer time)
  intent_ms?: number | null;

  /**
   * As-of of the grounding. Semantically "the time-point the substrate
   * was sampled at," distinct from `created_at` which is when the
   * artifact was made. Initially equals `created_at`; diverges when
   * an artifact is produced from a historical snapshot.
   *
   * REQUIRED — capture-or-lose-forever. This is the field that makes
   * freshness checkable against captured grounding (sources + routing).
   * See ADR-0023 §"Freshness as the artifact's stateful dimension."
   */
  valid_as_of: number;

  /**
   * Optional natural expiry — "current sprint status" expires at sprint
   * end; "who's on call" expires at rotation change; "what was Q3
   * revenue" has no expiry. Null when no natural expiry applies;
   * freshness is then computed against grounding instead.
   */
  valid_until?: number | null;

  /** Raw user-question text. */
  question_text: string;

  /**
   * The answer's factual S·P headline — the line the answer-first left
   * column leads with (the question is the dim second line). Composed
   * ONCE at the gateway write point from the captured routing facts
   * (`subject label · verb label`; fallback answers → the structured
   * `fallback_reason`), stored on the artifact, and read VERBATIM here
   * — per ADR-0028 Decision 4 and the codebase's synthesis-is-theater
   * principle, it is a CAPTURED FACT, never an LLM summary, never
   * re-derived on read. v1 is S·P (guaranteed-correct, archetype-blind);
   * object-enrichment (S·P·O) is a per-archetype write-point follow-up.
   * Empty string when no headline was captured (legacy/thin-routing
   * rows) — the UI degrades to `question_text`.
   */
  summary: string;

  /**
   * Resolved intent — subject, verb, parameters as the routing layer
   * resolved them. Preserved because re-running resolution wouldn't
   * reproduce the historical answer. Phase 1: derived from routing
   * when it arrives; null until then.
   */
  /**
   * WHAT THIS CLIENT SENT WITH THE QUESTION — set locally at turn start, never by a producer.
   *
   * THE GAP IT FILLS. The ruling is "slot in the strip, not in the question", and the phrase
   * goes byte-equal because of it. But the strip renders from `resolved_intent`, which does not
   * exist until the answer lands — so between the click and the answer the card showed a bare
   * question with no trace of the pick, and a person who had just chosen something saw no
   * evidence that they had.
   *
   * IT IS NOT `resolved_intent` AND MUST NOT BE MERGED INTO IT. That field is the server's
   * account of what it understood; this is the client's account of what it asked for. They can
   * DISAGREE — a bound slot the server refuses is exactly the case worth seeing — and a surface
   * that blended them would draw a refusal as an acceptance. When the real artifact lands the
   * strip renders from the server's fields and this one has done its job.
   *
   * PRESENTATION ONLY. It never reaches the wire: `label` is a display string and the request
   * body carries ids and words, nothing a person merely looked at.
   */
  answered_with?: AnsweredWith | null;

  /**
   * Notice-parts provenance (floor banner + per-part dropped_by/promoted_by/mpn), CLIENT-HELD
   * and SSE-ONLY: AnswerArtifactBundle has no provenance_floor and answer_artifact_writer.py
   * writes only the base Source props, so Electric's `sources` can never carry these. The
   * SSE `sources` event is the only carrier. Deliberately NOT in ELECTRIC_COVERED_FIELDS.
   */
  source_provenance?: SourcesProvenance | null;

  /**
   * WHAT THE SYSTEM UNDERSTOOD — the supervisor's `subtask_slots_decision` capture, written at
   * the disposition point where the accepted parameters, the refused ones, the per-slot
   * resolution outcomes and the route/ask/abstain decision all exist at once.
   *
   * `parameters` USED TO BE DECLARED HERE AND WAS NEVER WRITTEN BY ANYONE. The strip sourced
   * its slots from it and therefore rendered none — before the RESPEAK fold and after it. The
   * field is gone rather than kept beside the real ones: an orphan that looks authoritative is
   * exactly what a reader trusts, and its presence is what made a key nobody writes look like
   * a key somebody writes.
   *
   * The three below are the producer's own metadata keys, sealed against its declaration.
   */
  resolved_intent: {
    subject_uri?: string;
    verb_iri?: string;
    disposition?: string;
    /**
     * Per-slot resolution, for EVERY slot the resolver touched:
     * `{slot: {outcome, spoken, instance_id, instance_label, candidates}}`.
     *
     * This is what makes a narrowing disclosable — the reader's own words beside what they
     * were narrowed to. A slot present here was resolved; whether it was USED is a separate
     * question that `accepted_slots` and `refused_slots` answer.
     */
    slot_resolution?: Record<string, unknown>;
    /** `{slot: value}` — what actually reached the verb. */
    accepted_slots?: Record<string, unknown>;
    /**
     * Where each ACCEPTED slot got its value: `{slot: {value, source}}`. Produced by
     * `iagent_pure/slot_acceptance.py` `accept_slots`. `source` is an open set of tokens
     * (`picked`, `spoken`, `filled`, `supplied` today); read it with guards, since it can be
     * absent, a non-object, or missing a slot.
     */
    bound_slot_sources?: Record<string, unknown>;
    /**
     * The settings this answer was computed under, one entry per accepted param AND per default
     * used: `{slot: {value, source, kind?, label?, value_label?, referent?}}`. Produced by
     * invincible-agent PR #669 (`tests/planning/test_slot_labels_and_defaults.py`). `label`,
     * `referent` and `value_label` appear only when the server knows them. `kind` and `source`
     * are OPEN sets (`source` today: picked | spoken | supplied | filled | default; `""` when an
     * accepted param's path recorded none). A default appears ONLY here. A refused slot has no
     * entry. Answers stored before #669 have no `settings` key, so read it with guards.
     */
    settings?: Record<string, unknown>;
    /**
     * What the system declined to use, as RECORDS rather than sentences.
     *
     * It serialized as prose once (`"program_id='meridian' refused (undeclared)"`), so a
     * surface wanting the slot name had to parse an English sentence — presence-is-not-content
     * in a field, the same defect named when `too_many`'s count reached the card only inside
     * `message`. The producer's `Refusal.__str__` is unchanged and still right for a log line;
     * a payload is read by a renderer and gets its own shape.
     */
    refused_slots?: { name?: string; reason?: string; spoken?: string }[];
    /**
     * WHAT CAME BACK WHEN THE ATTEMPT FAILED — the engine's own account, not the router's.
     *
     * ABSENT, never empty, when nothing failed: `None` means no cause was recorded and a
     * present dict means one was captured. There is deliberately no third state, the same
     * absent-versus-empty rule the `disposal` split turns on.
     *
     * `status_code` and `body` are present ONLY when the engine ANSWERED. A timeout or a DNS
     * failure has no response, so those keys are missing while `exception` and `message` are
     * always there — which means the commonest infrastructure failure is the one carrying the
     * LEAST in the record, and must read as "the engine did not answer" rather than as blanks.
     *
     * `endpoint` is on every cause of a failed CALL. A cause without one was recorded by the BFF about its
     * own run: it carries `where`, and `step` / `trace_id` / `stalled_s` when known.
     *
     * `request_body` is what was actually SENT, not a reconstruction. Recovering the previous
     * one of these took a replay against the live pod with a hand-rebuilt body, then a second
     * read to trust the rebuild. If a 422 names a missing field, the body that omitted it is on
     * the same row.
     */
    failure_cause?: {
      exception?: string;
      status_code?: number;
      message?: string;
      endpoint?: string;
      request_body?: unknown;
      body?: string;
      where?: string;
      step?: string;
      trace_id?: string;
      stalled_s?: number;
    } | null;
  };

  /**
   * The chat-transcript message this artifact was produced FOR. Lets
   * the canvas show "which question this artifact answered" without
   * duplicating the question text into the Message. Bidirectional
   * reference: Message.artifactId points the other way.
   */
  message_id: string;

  /**
   * Lifecycle status for the UI. NOT the ADR's "artifact state"
   * (validity is). This is the pending→complete responsiveness flow
   * only — instant create in `pending`, transitions to `complete` when
   * the pipeline finishes, or `failed` on honest error.
   *
   * IMPORTANT: this field is a UI concern, NOT an ADR-modeled artifact
   * property. When this projection moves to Neo4j+Electric, this field
   * is COMPUTED/DERIVED, NOT persisted on the artifact node — the node
   * is born complete or it isn't born. See ADR-0023 §"Freshness as
   * the artifact's stateful dimension" for why generation-state is
   * never an artifact property: it's provenance-at-creation plus
   * transient UI, not state the artifact carries.
   */
  status: "pending" | "complete" | "failed";

  /**
   * The presentation predicate's output. Shape derived from `DashboardUI`
   * (components array) plus archetype hints. Null while pending.
   * Phase 1: comes from `ui_payload` / `final_payload` events.
   */
  rendered_output: {
    components: unknown[];
    archetype?: string;
    component_uri?: string;
    /**
     * THE ANSWER'S ACCOUNT SENTENCE: what it covered, left out or did not answer, in the
     * producer's words, one per line. Absent when there is nothing to say. Declared HERE, at the
     * answer level, and drawn under any card kind (ruled 2026-12-12; `lib/accountText.ts`).
     */
    account_text?: string;
    /**
     * HOW THE ARCHETYPE ABOVE WAS CHOSEN — the selector's own provenance.
     *
     * It sits BESIDE `archetype` because it is an account of that one field: which capability
     * won, out of how many, on what basis, and which cards were refused. `selection_basis` is
     * the discriminator between "the caller declared this archetype for this output type" and
     * "output_uri matched nothing, the search widened, and some card's contract happened to fit
     * the data" — the second being how a period series became a bar chart, correct-looking and
     * wrong.
     *
     * THE NAME IS THE PRODUCER'S, read from `169faef` rather than guessed. This field was
     * first written here as `presentation` — a name nothing emits — and the render would have
     * stayed silent forever while looking correct. `capabilities._with_selection_provenance`
     * sets `presentation_provenance`, and absence there is deliberate: a path that returned
     * before a selection ran gets NO key rather than a null one, so "no selection happened"
     * stays distinguishable from "a selection happened and reported nothing".
     */
    presentation_provenance?: unknown;
  } | null;

  /**
   * Provenance — answerer-side. The agent/user that PRODUCED this
   * artifact. Agent actors carry `version`/`endpoint`/`code_hash` for
   * repro/audit; user actors only carry their actor_id.
   *
   * Combined with `routing.action.owner_persona`, this carries the
   * ANSWERER-SIDE persona per ADR-0009. Structurally separate from
   * `produced_for` (user-side); conflating them is the bug ADR-0009
   * closed.
   *
   * Phase 1 reality: set to a `pending` sentinel at createPending, then
   * refined when `route_decision` arrives carrying the real engine
   * identity in `handled_by`. The lifecycle "pending sentinel → refined
   * by routing" is the artifact-update path the responsiveness flow
   * exercises (acceptance #2).
   */
  produced_by: {
    actor_type: "agent" | "user";
    actor_id: string;
    version?: string;
    endpoint?: string;
    code_hash?: string;
  };

  /**
   * Provenance — user-side. The requesting human. Per ADR-0009 this is
   * STRUCTURALLY SEPARATE from `produced_by`; conflating them is the
   * bug ADR-0009 closed.
   *
   * Today's claim gap [[pingsso-claim-gap]]: the PingSSO JWT lacks
   * `user_persona` / `entitled_domains` claims. The slot exists from
   * day one even though it's populated thinly (`user_id`,
   * `is_authenticated`); persona / entitlements stay nullable until
   * claims expand. Slot existing now means the claims expansion is a
   * populate, NOT a schema migration.
   *
   * IMPORTANT: a `null` persona here means "unknown user persona," NOT
   * a default value. Treating null as "default" would silently mask the
   * claim gap, which is the opposite of why the slot exists.
   *
   * Capture A per ADR-0025 / ADR-0026 step 6: `entitlement_source`
   * records where the persona / entitled_domains came from. Step 6
   * retired the JWT-claim path, collapsing the origin vocabulary from
   * three JWT-era values (claim / fallback / partial) to TWO honest
   * states that MUST match the backend's `Literal["topaz", "none"]`:
   *   "topaz" — Topaz returned a non-empty entitlement matrix.
   *   "none"  — Topaz returned nothing (unseeded user). HONEST-EMPTY:
   *             user_persona null, entitled_domains []. Never a
   *             fabricated default.
   * The persisted VALUE is what downstream code sees; the origin flag is
   * the audit fact that would otherwise be lost (capture-or-lose-forever
   * per `[[verify-subtle-acceptance-by-inspection]]`). Per
   * `[[optimistic-defaults-are-dishonest]]`: the client-side pending seed
   * defaults to `"none"` (the client truly doesn't know at pending-
   * creation time; the Electric-synced server value overwrites on first
   * apply) — NOT a fabricated `"topaz"`.
   */
  produced_for: {
    user_id: string;
    is_authenticated: boolean;
    user_persona?: string | null;
    entitled_domains?: string[] | null;
    entitlement_source: "topaz" | "none";
  };

  /**
   * The routing decision (subject, verb, confidence, handler,
   * `owner_persona`). The substrate already produces this as a
   * structured object; the artifact records it.
   *
   * `routing.action.owner_persona` is the ANSWERER-SIDE persona — the
   * persona the engine occupied when answering, distinct from
   * `produced_for.user_persona`. See ADR-0009 and the inline comment
   * on RouteDecision.action.owner_persona.
   *
   * Phase 1: comes from `route_decision` event. Null until then.
   */
  routing: RouteDecision | null;

  /**
   * Sources cited. Each `Source` is shaped as an addressable citation
   * (URI + type). Dedup-by-URN is a derived selector when needed; the
   * artifact carries the citations it made.
   *
   * Phase 1: comes from `sources` event. Empty array until then.
   * Monday+: each Source becomes its own `:Source` node and `:CITES`
   * is the edge; client-side, an array attached to the artifact is the
   * equivalent shape.
   */
  sources: Source[];

  /** Graph trace nodes (subject graph for the HUD's reasoning panel). */
  graph_trace: GraphTraceNode[];

  /** Verb-leg alternates — the untaken compatible verbs (role
   *  "alternate_verb"). Sibling to graph_trace; the decision-path diagram
   *  draws these as branches-not-taken. Empty when only one verb fit. */
  graph_trace_alternates: GraphTraceNode[];

  /**
   * Lineage — id of the artifact this follow-up was DERIVED_FROM. Null
   * for top-of-thread artifacts. One-hop sufficient for Phase 1;
   * multi-hop lineage queries become traversals once on Neo4j.
   *
   * Phase 1 almost always null (no follow-up detection yet in the
   * mock-backed flow); the seed signature accepts it so the lineage
   * edge can be captured the moment follow-up detection lands without
   * changing the creation API.
   */
  /**
   * BECOMING MULTI-VALUED (ADR-0050 §6.2): a canvas artifact carries one edge per PANEL, not
   * one edge. The engine lane has taken that change. The type admits both shapes NOW so the
   * producer can land without this side reverting the fold in the same hour — read it through
   * `lineageParentIds`, never directly.
   */
  derived_from_artifact_id?: string | string[] | null;

  /**
   * Substrate-write-state. Orthogonal to `status` — `status` is the
   * pipeline-lifecycle (pending/complete/failed), this is whether the
   * answer has been written to Neo4j as the substrate of record.
   *
   * - `persistence_pending` — initial value at delivery time; the
   *   cortex-bff Neo4j write is in flight (or queued for retry).
   * - `durable` — the cortex-bff Neo4j write succeeded; the artifact
   *   is in the graph-of-record.
   * - `persistence_failed` — cortex-bff's retry budget exhausted; the
   *   user has the answer, but it is NOT in the graph-of-record. The
   *   system honestly knows this; the dashboard would surface it.
   *
   * Per the planning doc §3.1 Decision 0 sub-decision: DO NOT collapse
   * into `status`. The two questions are orthogonal facts about the
   * artifact; collapsing them re-creates the same concept-conflation
   * class as the persona-conflation, the Message-vs-Artifact
   * conflation, and the canvas-overwrite (see
   * [[verify-subtle-acceptance-by-inspection]]).
   *
   * INTERIM under the Restate+topic successor: the durable handler
   * formalizes this via the journal (exactly-once, crash-resumable)
   * instead of a recorded honest-state. Retires with Decisions 0+1+3
   * per [[coupled-interim-mechanisms-retire-together]]. See
   * docs/plans/projector-build-plan.md §3.5 Through-line.
   */
  durability_status: "persistence_pending" | "durable" | "persistence_failed";

  /**
   * The projector's monotonic apply-order position (Decision 3
   * Option C: watermark-as-column on every artifact row, not a synced
   * row, not a separate shape). The cortex-bff writer assigns it from
   * a Neo4j sequence node on every UPDATE — including updates that
   * only flip `durability_status`. Bumped on EVERY apply per
   * [[verify-subtle-acceptance-by-inspection]]'s vestigial-watermark
   * defense.
   *
   * `0` is the pre-projection SENTINEL: it means the projector has
   * not yet assigned this artifact a real watermark (the client just
   * created a pending artifact locally; the SSE write hasn't completed
   * yet OR the projector hasn't read it back). Any positive value is
   * a server-assigned position.
   *
   * Distinct concept from `valid_as_of` — `valid_as_of` is the
   * semantic as-of of the grounding (ADR-0023's freshness primitive);
   * `watermark` is the transport-side apply-order position (Option
   * C's see-your-write primitive). Two distinct concept spaces; do
   * NOT collapse under any framing.
   *
   * INTERIM under the Restate+topic successor: the topic offset
   * becomes the position; the per-row watermark column becomes
   * redundant scaffolding. Retires with Decisions 0+1+3 per
   * [[coupled-interim-mechanisms-retire-together]]. See
   * docs/plans/projector-build-plan.md §3.4 Decision 3 (RESOLVED
   * Option C) and §3.5 Through-line.
   */
  watermark: number;

  /**
   * TASK marker. Present ONLY on synthetic artifacts adapted from a HITL
   * task (id prefixed `task:`), absent on answer artifacts. It makes a task
   * a first-class timeline/canvas/HUD citizen: the same `currentArtifactId`
   * selection signal, the same archetype rendering (GROUPED_REVIEW /
   * APPROVAL_TASK), the same HUD contract. `task_state` is the TASK's own
   * pending/resolved state — distinct from `status` (which is always
   * `complete` for a task-artifact so it displays). Pending-is-a-state: the
   * timeline styles the row from `task_state` at its chronological position,
   * never relocating it. Kept in sync with `useHumanTaskStore` by the
   * task→artifact reconciler.
   */
  task_ref?: TaskRef;
}

/** The HITL task a synthetic task-artifact stands for (see Artifact.task_ref). */
/**
 * EVERY TERMINAL STATE A TASK CAN REACH, AND IT IS ONE DECLARATION ON PURPOSE.
 *
 * This union was declared TWICE — here with six values and again inside `ApprovalTaskPayload`
 * with four — so a task arriving `acknowledged` was a type error at one consumer and fine at the
 * other. Two declarations of one fact drift, and the narrower one silently governs whichever
 * surface imports it. There is now one, and `ApprovalTaskPayload` references it.
 *
 * TERMINAL STATES ARE PER SPECIES: a triage task ends `acknowledged`/`redriven` and never
 * `approved`; the server refuses the wrong verb on a species with a 422. Grouped by the species
 * that produces them — MEASURED by invincible-agent-65 against the composed declaration (seed
 * plus the in-repo sample overlay), not listed from memory:
 *
 *   approval            approved, rejected, expired
 *   triage              acknowledged, redriven
 *   risk acceptance     accepted, returned_for_rework
 *   concurrence         concurred, not_concurred, returned_for_rework
 *   hazard link review  linked, new_hazard, dismissed
 *   safety redraft      redrafted, withdrawn
 *
 * ⛔ `redrafted` AND `withdrawn` WERE ABSENT from the list relayed earlier and present in the
 * measurement — the difference between a summary of a declaration and the declaration.
 *
 * `pending` IS THE OPEN STATE AND NEVER A RESOLUTION. The producer refuses it as a stored
 * outcome: it is the only status the queue reads as OPEN, so storing it would hand a resolved
 * task back to every queue that filters on it. It stays in the union because a task genuinely IS
 * pending before it resolves — the one value the `=== "pending"` checks depend on.
 *
 * ⛔ THE RENDERER IS AHEAD OF THE PRODUCER. The producer half landed at `ad29f5c` and is not
 * rolled, so nine of these cannot arrive yet. That is the SAFE direction, and their absence is
 * not evidence the values are wrong — the same note the `no_outcome` branch carries.
 */
export type TaskState =
  // approval
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  // triage
  | "acknowledged"
  | "redriven"
  // risk acceptance and concurrence
  | "accepted"
  | "concurred"
  | "not_concurred"
  | "returned_for_rework"
  // hazard link review
  | "linked"
  | "new_hazard"
  | "dismissed"
  // safety redraft
  | "redrafted"
  | "withdrawn";

export interface TaskRef {
  /** HumanTask.taskId — the /act + fetchReviewBatch key. */
  taskId: string;
  workflowId: string | null;
  /** grouped_review | pcn_disposition | workflow_ack | access_request. */
  kind: string;
  /** The TASK's state (not the artifact's UI status). Terminal states are PER SPECIES:
   *  a triage task ends acknowledged/redriven, never approved/rejected — the server refuses
   *  those verbs on it (422). Only `pending` is load-bearing for filtering. */
  task_state: TaskState;
  /** The decision that settled it, when this page holds one (`HumanTask.decision`). Drawn in place of
   *  `task_state` by `taskStateWord`; absent on an open task and after a reload. */
  decision?: string;
  audience: string;
  requestedBy: string;
  subjectRef: string | null;
}

/** Request payload for the interview stream endpoint */
export interface InterviewRequest {
  message: string;
  // Required: identifies the chat thread / DagsterRunTracker key on the
  // backend. Omitting it used to cause the gateway to mint a fresh UUID
  // per request, defeating dedup and launching duplicate Dagster runs.
  session_id: string;
  current_graph_json?: string;
  /**
   * Client-supplied AnswerArtifact id. Hop 3 (Electric → store) needs
   * cortex-ui's locally-created pending artifact id to equal the
   * server's persisted artifact id, otherwise Electric streams the
   * real artifact with a DIFFERENT id, `existingIdx === -1`, and the
   * pending stays foregrounded with empty data while the real one
   * sits unviewed. `useInterviewAgent` passes the same `artifactId`
   * it gave to `createPendingArtifact`; cortex-bff uses it as the
   * persisted id; Electric upsert finds the pending row by id and
   * merges in place.
   */
  artifact_id?: string;
  /**
   * ADR-0026 step 4: per-prompt persona/domain override from the
   * picker. Both together = override this request; both absent =
   * server falls back to the caller's `entitlements.default` (or
   * first cell, or legacy JWT-claim path). Server 400s if only
   * one is set. Server 403s (`cell_not_entitled`) if the cell is
   * outside the caller's entitlement matrix.
   */
  active_persona?: string;
  active_domains?: string[];
  /**
   * ADR-0033: THE ANSWER TO AN ASK. `{slot_name: chosen_id}` for a pick made from a menu this
   * system offered. Absent on every ordinary turn.
   *
   * THE NAME IS LOAD-BEARING AND IS NOT `slots`. `gateway.py` declares
   * `bound_slots: dict[str, str] | None` and reads `request.bound_slots`; posting `slots`
   * parses as None and the pick DEFAULTS SILENTLY — a wrong answer with no error anywhere.
   * The name is built from `BOUND_SLOTS_FIELD` rather than typed at the call site, and sealed.
   *
   * SEPARATE FROM `message`, never encoded into it. Routing a pick through the phrase would
   * re-parse it, and re-parsing is the one thing BIND exists to forbid.
   *
   * NOT TRUSTED BY THE SERVER, which is the design: the supervisor RECOMPUTES the menu for the
   * verb and slot and refuses a pick that is not on it. Neither side holds the offered set —
   * no client echo (self-certifying) and no server-held state (a lifetime the stateless
   * re-route exists to avoid).
   */
  bound_slots?: Record<string, string>;
  /**
   * ADR-0033 LINEAGE: THE ARTIFACT THIS TURN IS ANSWERING — the ask whose card the reader
   * clicked. Absent on every ordinary turn.
   *
   * A CLAIM, NOT A DECISION. The server honours it only when the turn actually carries an
   * answer (a pick or words) and refuses it otherwise, returning it on the artifact under a
   * DIFFERENT name, `derived_from_artifact_id`. Two names because the check would look like a
   * rename under one — and the check is load-bearing: the write is a MERGE on the parent id,
   * and MERGE CREATES what it cannot find, so an unguarded claim would conjure an artifact into
   * the provenance graph by naming it.
   */
  answering_artifact_id?: string;
  /**
   * A MEASURE PICKED FROM `GET /askable_measures`: `{verb, bindings}`, `verb` as listed. `message` is only a LABEL
   * for it (the entry display name). The server takes the subject from its OWN list and refuses a verb not on it
   * (422); it also refuses this beside `seed_panel` or `answering_artifact_id` (422), so a pick sends neither.
   * Sent with the SAME active_persona / active_domains the list was fetched with, or the pick is checked
   * against the default cell.
   */
  askable_pick?: { verb: string; bindings: Record<string, string> };
  /**
   * ADR-0033 RESPEAK: THE ANSWER TO AN ASK THAT HAD NO MENU. Two scalars, because such an ask
   * asks about exactly one slot and there is exactly one answer — a dict would reimport the
   * `{}`-versus-absent ambiguity `bound_slots` is careful about, for no gain.
   *
   * SEPARATE FROM `bound_slots`, AND THE SEPARATION IS THE SAFETY. A RESPEAK ask had no menu
   * by construction, so `validate_bound_slots` refuses its slot as `no_menu` by design;
   * routing unvalidatable words through the validated path would 422 or default silently.
   *
   * AND NOT CONCATENATED INTO `message`. That is the whole point: the composed phrase
   * `Provide the current funding status. (program_id: meridian)` was machine syntax on top of
   * a paraphrase, rendered as the user's question. The phrase stays byte-equal to what the
   * person typed and the answer travels here.
   *
   * Built from `SPOKEN_SLOT_FIELD` / `SPOKEN_ANSWER_FIELD` rather than typed at the call site,
   * and sealed against the gateway's own declaration.
   */
  spoken_slot?: string;
  spoken_answer?: string;
}

// ── ADR-0026 entitlement matrix ────────────────────────────

/**
 * One (persona, domain) cell the user is entitled to. The GENERATED shape: the producer declares
 * persona and domain `str | None`. A null is a backend defect that cortex SHOWS as "unset" and never
 * coerces (architect ruling 2026-10-28); usePersonaStore keeps it out of every selection.
 */
export type EntitlementCell = GeneratedCell;

/**
 * Response body for GET /me/entitlements -- the GENERATED shape.
 *
 * `authz_id`: the key a drop's `on_behalf_of` must echo to be a self-drop (gateway
 * `_admit_on_behalf_of`). NOT the email: at work `USER_ENTITLEMENT_CLAIM` is `preferred_username`.
 * Null from a BFF older than invincible-agent `7a98f7bd` -- see `src/lib/dropIdentity.ts`.
 * `email`: display only -- never an `on_behalf_of`.
 * `source`: provenance flag (topaz | cache | none); null is shown, not defaulted.
 */
export type Entitlements = GeneratedEntitlements;


import { create } from "zustand";
import type { Artifact, RouteDecision, Source, GraphTraceNode } from "@/api/types";
import { TASK_ARTIFACT_PREFIX } from "@/lib/taskArtifact";
import { INGEST_ARTIFACT_PREFIX } from "@/lib/ingestArtifact";
import {
  applyElectricOps,
  filterLiveOps,
  INITIAL_ANSWER_PAGING,
  type AnswerPaging,
  type AnswerSearch,
  type BodyState,
  type ElectricOp,
} from "@/lib/electricApply";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { summaryToArtifact, type AnswerBody, type AnswersPage } from "@/lib/answersWire";
import type { SourcesProvenance } from "@/lib/sourceProvenance";
import { readControls, type AnswerControls } from "@/lib/answerControls";
import type { CanvasAdmissionEntry, CanvasSetting } from "@/lib/canvasTransport";

/** The live-settings state of one card (`answerControls` flag). */
export interface RerunState {
  /** Bumped by every change; a result whose token is no longer the card's is discarded. */
  token: number;
  status: "idle" | "updating" | "value_refused" | "measure_refused" | "failed" | "readonly";
  reason?: string;
  traceId?: string | null;
  /** The last chosen values that ran; a refused value reverts to these. */
  lastRan: Record<string, string>;
  pending?: Record<string, string>;
  /** Which refusal made the card read-only (`not_here` / `not_newest`). */
  why?: "not_here" | "not_newest";
  /** Values the search route returned, per param, for the drawn answer. */
  searched: Record<string, string[]>;
}

export const IDLE_RERUN: RerunState = { token: 0, status: "idle", lastRan: {}, searched: {} };

/** `canvasSettings` flag: one canvas's settings set, as the bar last read it. */
export interface CanvasSettingsRecord {
  settings: CanvasSetting[];
  settingVersion: number;
  /** The newest `setting_version` an admission returned; a result of an older one is never drawn. */
  latestAdmitted: number;
}

/** `canvasSettings` flag: what one card on a canvas shows while a canvas change is out or after it did not take. */
export interface CanvasCardState {
  version: number;
  status: "updating" | "value_refused" | "measure_refused" | "failed" | "readonly";
  reason?: string;
  traceId?: string | null;
  /** The canvas values this card is updating to / was refused, as "<label>: <value label>" pairs. */
  shown: { label: string; valueLabel: string; /** The value the card's previous answer was computed with. */ computedWith?: string }[];
}

/** `canvasSettings` flag: the bar's account of the latest admitted change. */
export interface CanvasRunState {
  version: number;
  entries: CanvasAdmissionEntry[];
  /** answerId -> the outcome that landed. */
  landed: Record<string, string>;
  /** Wall-clock ms the admission was received (the deadline's origin). */
  receivedAt: number;
  /** A refused or failed change: nothing ran. */
  error?: string;
}

/** Do two task-artifacts carry the same displayed content? Compares the fields
 *  that matter for rendering (task_ref + display) and `rendered_output` BY
 *  REFERENCE (a preserved lazy-fetched batch is the same ref). Used so the
 *  reconciler can REUSE the existing object when a re-delivered task is
 *  unchanged — otherwise a fresh object churns the render tree and an
 *  in-progress edit (a review override + reason) is wiped by a remount. */
function taskArtifactContentEqual(a: Artifact, b: Artifact): boolean {
  if (a === b) return true;
  if (a.rendered_output !== b.rendered_output) return false;
  if (a.summary !== b.summary || a.created_at !== b.created_at || a.status !== b.status) return false;
  const ra = a.task_ref;
  const rb = b.task_ref;
  if (!ra || !rb) return ra === rb;
  return (
    ra.task_state === rb.task_state &&
    ra.decision === rb.decision &&
    ra.kind === rb.kind &&
    ra.audience === rb.audience &&
    ra.requestedBy === rb.requestedBy &&
    ra.subjectRef === rb.subjectRef &&
    ra.workflowId === rb.workflowId &&
    ra.taskId === rb.taskId
  );
}

/** Do two drop-artifacts show the same thing? The component is rebuilt on every sync, so it is
 *  compared by value; the reconciler reuses the old object when nothing a row draws changed. */
function ingestArtifactContentEqual(a: Artifact, b: Artifact): boolean {
  return (
    a.summary === b.summary &&
    a.created_at === b.created_at &&
    a.question_text === b.question_text &&
    JSON.stringify(a.rendered_output) === JSON.stringify(b.rendered_output)
  );
}

/**
 * Hop 3 of the projector build plan
 * (docs/plans/projector-build-plan.md commit 0eda9f7 §4 Hop 3 Part 2).
 *
 * Provenance instrumentation for updateArtifact — Shape A of Load 2.
 *
 * Every call to updateArtifact passes a `source` tag identifying who
 * wrote it. The store records the source of the LAST update for each
 * (artifactId, fieldName) pair. Part 2's absence-of-SSE probe reads
 * `_lastUpdateSource` and asserts every Electric-covered field's
 * last-update-source is `electric:*`, none are `sse:*`.
 *
 * Without provenance, a future PR could silently re-add SSE-driven
 * updates for routing/sources/graph_trace and the test would still
 * pass (because Electric also writes the field and the value would
 * be correct from BOTH sources). The provenance tag is the durable
 * defence against SSE-handler reintroduction.
 *
 * The Electric-covered fields are documented in ELECTRIC_COVERED_FIELDS
 * below; the test reads that constant and the provenance map together.
 */
export type UpdateSource =
  // Electric subscription delivered the Postgres projection row.
  | "electric:answer_artifact_projection"
  // `GET /answers` summaries / `GET /answers/{id}/body` (the `answerSummaries` flag). REST may
  // write the Electric-covered fields ONLY under these tags, never an `sse:*` one.
  | "rest:answers"
  | "rest:answers_body"
  // SSE event handler in useInterviewAgent. Should NOT appear as the
  // last source for any field in ELECTRIC_COVERED_FIELDS after Hop 3.
  | "sse:route_decision"
  | "sse:sources"
  | "sse:graph_trace"
  | "sse:ui_payload"
  | "sse:final_payload"
  | "sse:pipeline_error"
  | "sse:stream_end"
  // Local writes: creating a pending artifact, the onError fallback
  // marking it failed, etc. These are NOT Electric-covered (they're
  // about client-side liveness, not substrate state).
  | "local:create_pending"
  | "local:onerror_failed"
  // Task-artifact: the review batch lazy-fetched (get_batch) on first selection
  // and written into the GROUPED_REVIEW component. Client-side liveness, not
  // substrate state — like the other local:* tags.
  | "local:task_batch"
  // Dev-only: mock-grounding emitter writes synthesizing what
  // Electric would have delivered if Postgres+projector were
  // running locally. Fires ONLY when isMockGroundingEnabled() is
  // true — guarded by the env var or localStorage key. Distinct
  // from `sse:*` deliberately: the Part 2 absence probe checks
  // for `sse:*` tags on Electric-covered fields; mock-grounding
  // writes carry their own tag so the probe remains a valid
  // production assertion. In production runs this tag MUST NOT
  // appear (mock mode is off) — its presence on an Electric-
  // covered field at rest is itself a bug indicating mock-mode
  // leaked into production. Added 2026-06-29 to close the gap
  // where the mock fired events client-side but the UI's
  // Electric-backed rendered_output / sources / routing stayed
  // null because no Postgres was in the loop.
  | "mock-grounding";

/**
 * Fields the Electric subscription is the sole source of truth for
 * post-Hop-3. After this hop, no SSE handler may drive these fields
 * onto the store — only `electric:answer_artifact_projection` may.
 * (With the `answerSummaries` flag ON, Electric carries summary columns only and REST also
 * writes these fields: `rest:answers` for summaries, `rest:answers_body` for the body read on
 * open. The absence probe is unchanged: the last source is still never `sse:*`.)
 *
 * Part 2's absence probe asserts: for every artifact, every field in
 * this list whose `_lastUpdateSource` is set is `electric:*`, never
 * `sse:*`. (Fields untouched by either side are allowed to be
 * absent from `_lastUpdateSource` — the assertion is `last == sse`
 * is FALSE for these fields, not that `last == electric` is TRUE.)
 *
 * These match what cortex-bff writes into Neo4j (Hop 1) and what the
 * projector copies into Postgres (Hop 2): routing, sources, graph_trace,
 * rendered_output, status, durability_status, watermark. The first
 * four were SSE-driven pre-Hop-3; the last three are new fields the
 * projector covers exclusively.
 *
 * `produced_by` and `resolved_intent` are also Electric-covered
 * because route_decision used to refine them in the SSE path; the
 * Electric row contains the same refinement and the SSE handler
 * MUST NOT touch them post-Hop-3.
 */
export const ELECTRIC_COVERED_FIELDS: readonly (keyof Artifact)[] = [
  "routing",
  "sources",
  "graph_trace",
  "rendered_output",
  "status",
  "durability_status",
  "watermark",
  "produced_by",
  "resolved_intent",
  "summary",
  // The producer`s own measurement of how long the answer took. Listed here
  // because it arrives ONLY via the projection — no local path writes it, and
  // the absence probe should say so if one ever starts.
  "duration_ms",
  // The producer`s own measured /route_intent time (PROPOSED field); arrives ONLY via the projection, like duration_ms.
  "intent_ms",
  // ── Added by the derived coverage check, not by anyone noticing ──────────────
  //
  // Both were projected by `rowToArtifact` and absent from this list, which meant
  // the absence probe never asked about them and reported green over them
  // forever. They meet the `duration_ms` rule above exactly: nothing local
  // writes either one, so an `sse:*` tag on them at rest is a bug.
  //
  // `derived_from_artifact_id` is the one that mattered. It is the LINEAGE the
  // whole ask-fold reads — which pick a given answer replaced — so an SSE path
  // that started writing it would have had the canvas following a
  // client-invented parent, silently, with nothing able to notice.
  "derived_from_artifact_id",
  // Sibling of the covered `graph_trace`, and its own comment in `rowToArtifact`
  // calls it projector-covered. Being a sibling of a covered field is not what
  // put it here; having no local writer is.
  "graph_trace_alternates",
] as const;

/**
 * Canvas store — the artifact-collection foundation per ADR-0023.
 *
 * This store replaces the previous single-slot `activeComponents`
 * shape (which was `[[canvas-overwrite-lies]]` literally in source:
 * every new turn overwrote the previous answer, the canvas could
 * only ever show "the latest"). The new shape is a COLLECTION of
 * durable `Artifact` objects with a `currentArtifactId` foregrounded.
 *
 * Phase 1 acceptance criteria embedded in the contract:
 *
 *   - #1 (Artifact shape): the collection holds full ADR-0023
 *     `Artifact` rows including `valid_as_of`, `valid_until`,
 *     `produced_for` (with nullable persona/entitlement slots),
 *     `produced_by`. The Artifact type itself enforces this; the
 *     store just holds rows.
 *
 *   - #2 (update-in-place): the store exposes BOTH
 *     `createPendingArtifact` (append a pending row at turn start —
 *     instant responsiveness) AND `updateArtifact` (patch in place as
 *     pipeline events arrive — pending→complete TRANSITIONS, does NOT
 *     replace). An append-only store would either duplicate
 *     (pending + complete as separate rows) or lose the
 *     responsiveness. Both methods are exercised by the
 *     create-pending → update-complete flow in `useInterviewAgent`.
 *
 *   - #3 (Message ≠ Artifact): the store knows nothing about
 *     `Message`. Artifacts reference messages by `message_id`;
 *     messages reference artifacts by `artifactId`. They live in
 *     different stores, intentionally — collapsing them is the
 *     concept-conflation trap acceptance #3 prevents.
 *
 * Monday+: this store becomes a read-through cache over the
 * Electric-synced projection from Neo4j. `createPendingArtifact` /
 * `updateArtifact` become local-write-then-await-sync. The Artifact
 * type stays put; only the source-of-truth path changes.
 */
interface CanvasState {
  /**
   * The durable artifact collection. Append-and-update, never
   * overwrite. The canvas is a VIEW over this collection.
   */
  artifacts: Artifact[];

  /**
   * The foregrounded artifact id — what the canvas renders right now.
   * Phase 1: usually the most-recently-created one. Future UI metaphor
   * (tabs / projects / free-spatial — deferred per ADR-0023) decides
   * how the user selects among artifacts; the data shape supports any
   * of those metaphors.
   */
  currentArtifactId: string | null;

  /**
   * True iff `currentArtifactId` was set by an explicit user action
   * (createPendingArtifact, setCurrentArtifact) since the last
   * clearCanvas. Used by `electricUpsertArtifact` to decide whether
   * Electric's hydrate-time rows may auto-foreground the
   * highest-watermark artifact.
   *
   * Without this flag, Electric stream-order determines the foreground:
   * the FIRST row received locks currentArtifactId (because once
   * non-null, subsequent upserts respect it). Electric streams shapes
   * in apply-order, so on refresh you'd land on the OLDEST artifact
   * instead of the newest. This flag lets the store keep auto-
   * foregrounding (always picking highest-watermark) until the user
   * acts.
   */
  currentArtifactSetByUser: boolean;

  /** UI affordance: the canvas reveals (animates in) when content arrives. */
  isRevealing: boolean;

  /** Persona/tab filter (e.g. "ALL" or a persona key). */
  activeTab: string | null;

  /** Inspector panel state (deep-dive on a specific node within an artifact). */
  inspectedNodeId: string | null;
  isInspectorOpen: boolean;

  /**
   * Per-artifact per-field provenance of the LAST update.
   *
   * `_lastUpdateSource[artifactId][fieldName] = UpdateSource`. The
   * provenance is tagged AT THE CALL SITE (not computed after the
   * fact) — every updateArtifact / electricUpsertArtifact / etc.
   * passes its `source` and the store records it for each field in
   * the patch. Per [[verify-subtle-acceptance-by-inspection]], the
   * tag-at-source design is what makes the provenance unforgeable;
   * a post-hoc tag could lie.
   *
   * Read by Part 2's absence probe (test_hop3_electric_vs_sse_provenance).
   * Bounded by the artifact collection size; reset by clearCanvas.
   *
   * INTERIM under Decisions 0+1+3 — when Electric retires, the
   * provenance map's surface area collapses to "local writes only"
   * (no SSE, no Electric); the map either dies or becomes a debug
   * affordance. The map's job today is to PROVE no SSE source
   * touched an Electric-covered field; that proof obligation
   * dissolves with the SSE path.
   */
  _lastUpdateSource: Record<string, Partial<Record<keyof Artifact, UpdateSource>>>;

  /**
   * `answerSummaries` flag ON only. Whether each answer's body has been read; a missing key is
   * `absent`. A stub from `/answers` has no body, so the rail never fetches one: the canvas does,
   * for the OPENED answer (`ensureBody` in `src/lib/answersPaging.ts`).
   */
  bodies: Record<string, BodyState>;
  /** `answerControls` flag: the served `controls` block per answer id (no entry when none was served). */
  controls: Record<string, AnswerControls>;
  /** New answer id -> the answer it re-ran. */
  rerunOf: Record<string, string>;
  /** Live-settings state per card id. */
  rerun: Record<string, RerunState>;
  /** Merge a patch into a card's state (created idle when absent). */
  patchRerun: (cardId: string, patch: Partial<RerunState>) => void;
  /** Add a body-less stub for a re-run's new answer (a held id is left alone) and record `rerunOf`. */
  addRerunStub: (newId: string, ofId: string) => void;
  /** Move the card from `fromId` to `toId`: its state, and `currentArtifactId` if it was `fromId`. */
  moveRerunCard: (fromId: string, toId: string, patch: Partial<RerunState>) => void;
  /** `canvasSettings` flag: answer id -> the canvas whose change produced it. */
  canvasIdOf: Record<string, string>;
  /** Per canvas: the settings set the bar holds. */
  canvasSettings: Record<string, CanvasSettingsRecord>;
  /** Per canvas + card (`canvasCardKey`): the card's state under a canvas change. */
  canvasCard: Record<string, CanvasCardState>;
  /** Per canvas: the latest admitted change's progress. */
  canvasRun: Record<string, CanvasRunState>;
  /** Per canvas: the answer ids the stage draws (set by the bar). */
  canvasCards: Record<string, string[]>;
  setCanvasSettings: (canvasId: string, patch: Partial<CanvasSettingsRecord>) => void;
  setCanvasIdOf: (answerId: string, canvasId: string) => void;
  /** `null` clears the card's state. */
  setCanvasCard: (key: string, state: CanvasCardState | null) => void;
  setCanvasRun: (canvasId: string, run: CanvasRunState | null) => void;
  /** Record a landed outcome, only while `version` is still the run's. */
  landCanvasCard: (canvasId: string, version: number, answerId: string, outcome: string) => void;
  setCanvasCards: (canvasId: string, ids: string[]) => void;
  /** `subject` from the `/answers` item (the S·P subject), kept for a cluster label while `routing` is null. */
  subjects: Record<string, { uri: string; label: string }>;
  /** The unfiltered `/answers` pages; `frontier` bounds which live Electric rows are kept. */
  answerPaging: AnswerPaging;
  /** A server-side search (its own pages), or null. While set, the rail lists exactly `ids` for answers. */
  answerSearch: AnswerSearch | null;
  /** Upsert a page of summaries as body-less stubs (a held id is left alone) and advance the paging. */
  applyAnswersPage: (page: AnswersPage, q: string | null) => void;
  setBodyState: (id: string, state: BodyState) => void;
  /** Merge a body read on open and mark it `loaded`. */
  applyAnswerBody: (id: string, body: AnswerBody) => void;
  setAnswerPaging: (patch: Partial<AnswerPaging>) => void;
  setAnswerSearch: (search: AnswerSearch | null) => void;

  /**
   * Create a new PENDING artifact for this turn.
   *
   * Phase 1 acceptance #2: this is the create-pending half of the
   * create-pending→update-complete responsiveness flow. The artifact
   * appears IN THE COLLECTION immediately (canvas can show "I heard
   * you, working on it" without waiting for the pipeline to finish),
   * then transitions to complete via `updateArtifact` when the
   * pipeline's events arrive.
   *
   * The seed accepts only fields the caller KNOWS at turn-start:
   * `id`, `message_id`, `question_text`, `produced_for`. Routing,
   * sources, graph_trace, rendered_output are all null/empty until
   * the pipeline reports them; `produced_by` is set to a `pending`
   * sentinel and refined by `updateArtifact` when the routing
   * decision arrives carrying real engine identity.
   *
   * `derived_from_artifact_id` is in the signature (even though Phase 1
   * will almost always pass null) so the lineage edge is capturable
   * at creation when follow-up detection ships later. Without it in the
   * seed signature, lineage would be structurally uncapturable later
   * without changing the creation API — capture-or-lose-forever
   * bites.
   */
  createPendingArtifact: (seed: {
    id: string;
    message_id: string;
    question_text: string;
    produced_for: Artifact["produced_for"];
    /**
     * Optional lineage to a prior artifact when the query is a
     * follow-up. Almost always null in Phase 1 (no follow-up detection
     * yet in the mock-backed flow); the seed accepts it so the lineage
     * edge can be captured at creation when detection lands later
     * without changing this API — capture-or-lose-forever.
     */
    derived_from_artifact_id?: string | null;
    /**
     * What this client sent beside the question — a pick or typed words answering an ask.
     * CAPTURED AT CREATION for the same reason lineage is: the in-flight card has no other
     * source for it, and the moment passes.
     */
    answered_with?: Artifact["answered_with"];
  }) => void;

  /**
   * Patch an existing artifact by id.
   *
   * Phase 1 acceptance #2: the update-in-place half of the flow.
   *
   * Hop 3 (this commit): callers MUST pass a `source` tag identifying
   * who is writing (per [[verify-subtle-acceptance-by-inspection]] —
   * tag-at-source, not post-hoc). The store records the source for
   * each field in the patch in `_lastUpdateSource[id]`. Part 2's
   * absence probe reads this map to assert no SSE source touched any
   * Electric-covered field. Without the source parameter, a future
   * regression that re-adds SSE writes for Electric-covered fields
   * would be invisible to the test.
   *
   * Post-Hop-3 SSE handlers may STILL call updateArtifact (e.g., the
   * onError fallback marking the artifact failed when the SSE stream
   * itself dies — that's a client-side liveness concern, not a
   * substrate-state concern), but ONLY for fields NOT in
   * ELECTRIC_COVERED_FIELDS. The absence probe enforces this.
   *
   * `updated_at` is bumped automatically on every patch.
   */
  updateArtifact: (id: string, patch: Partial<Artifact>, source: UpdateSource) => void;

  /**
   * Upsert from an Electric-synced projection row. The Postgres-side
   * shape comes through `@electric-sql/client`; we coerce it to an
   * `Artifact` and either:
   *   - patch the existing row (preserves question_text + message_id
   *     captured at create-pending; the projection echoes these but
   *     the client's local row is the canonical source for them in
   *     the create-pending → Electric-fill flow), OR
   *   - append a new row (Electric is the sole source — happens on
   *     page reload or when an artifact was created in another tab).
   *
   * All fields written via this path are tagged
   * `electric:answer_artifact_projection` in the provenance map.
   *
   * Hop 3 (this commit) is where this method ships; before this commit
   * the store had no Electric path and SSE handlers drove every
   * field. See useArtifactsSubscription in src/lib/electric.ts for
   * the caller; the conversion lives there to keep the store's
   * surface area on the data shape, not the wire shape.
   */
  electricUpsertArtifact: (artifact: Artifact) => void;
  /** One `subscribe` batch in ONE `set()` (one subscriber notification). */
  electricApplyBatch: (ops: readonly ElectricOp[]) => void;

  /**
   * Remove an artifact from the collection — driven by Electric `delete`
   * operations (the projector grew a delete path: rows can now be pruned
   * from `answer_artifact_projection`, e.g. clearing pre-summary
   * artifacts). If the removed artifact was foregrounded, the selection
   * clears so the canvas doesn't dangle on a gone id.
   */
  removeArtifact: (id: string) => void;

  /**
   * Reconcile the synthetic TASK artifacts (id-prefixed `task:`) to exactly the
   * supplied set — upsert each, drop task-artifacts no longer present, and leave
   * every ANSWER artifact untouched. Preserves an existing task-artifact's
   * `rendered_output` when the incoming one is null (keeps a lazy-fetched review
   * batch across a task-state update). The task→artifact reconciler calls this.
   */
  reconcileTaskArtifacts: (taskArtifacts: Artifact[]) => void;

  /**
   * Reconcile the synthetic DROP artifacts (id-prefixed `ingest:`) to exactly the supplied set,
   * as `reconcileTaskArtifacts` does for tasks: upsert in place (an unchanged drop keeps its
   * object, so its row does not re-render), drop the ones no longer present, touch no other
   * artifact. The ingest sync hook calls this.
   */
  /**
   * `renamed` maps an entry's old id to its new one (a turn's id gives way to its ingest id once
   * the upload is accepted), so an OPEN entry stays open across the switch.
   */
  reconcileIngestArtifacts: (ingestArtifacts: Artifact[], renamed?: Readonly<Record<string, string>>) => void;

  /** Foreground a specific artifact (canvas view selection). */
  setCurrentArtifact: (id: string) => void;

  setActiveTab: (tab: string) => void;
  openInspector: (nodeId: string) => void;
  closeInspector: () => void;

  /**
   * Reset the entire collection. Intentional escape hatch — used by
   * `useInterviewStore.reset()` when the whole session resets. NOT
   * called on a per-turn basis (that would re-introduce the
   * canvas-overwrite class).
   */
  clearCanvas: () => void;
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  artifacts: [],
  currentArtifactId: null,
  currentArtifactSetByUser: false,
  isRevealing: false,
  activeTab: "ALL",
  inspectedNodeId: null,
  isInspectorOpen: false,
  _lastUpdateSource: {},
  bodies: {},
  controls: {},
  rerunOf: {},
  rerun: {},
  canvasIdOf: {},
  canvasSettings: {},
  canvasCard: {},
  canvasRun: {},
  canvasCards: {},
  subjects: {},
  answerPaging: INITIAL_ANSWER_PAGING,
  answerSearch: null,

  createPendingArtifact: (seed) =>
    set((state) => {
      const now = Date.now();
      const artifact: Artifact = {
        id: seed.id,
        created_at: now,
        updated_at: now,
        // valid_as_of initially equals created_at; diverges later if the
        // artifact represents a historical snapshot (Phase 1 doesn't
        // produce those, but the field is required from day one so
        // freshness is checkable when it does — capture-or-lose-forever).
        valid_as_of: now,
        valid_until: null,
        question_text: seed.question_text,
        // Honest-absent until the answer lands: the S·P headline is
        // composed at the gateway write point (routing is final) and
        // arrives via Electric. The pending row has no routing yet, so
        // no headline; the UI degrades to question_text meanwhile.
        summary: "",
        resolved_intent: {},
        message_id: seed.message_id,
        status: "pending",
        rendered_output: null,
        // Honest-absent, and present as a KEY rather than omitted: an answer that
        // has not finished has no duration, and the provenance map can only tag a
        // field the object actually carries. Omitting it would leave the row
        // claiming no local baseline for a field the Electric boundary later
        // writes — which is precisely what the absence probe exists to catch.
        duration_ms: null,
        intent_ms: null, // PROPOSED producer field; present-as-key for the same reason as duration_ms
        // produced_by starts as a pending sentinel because the agent
        // identity isn't known at turn-start; refined when the
        // route_decision event arrives carrying real handled_by.
        // This is the "lifecycle transition" acceptance #2 exercises.
        produced_by: {
          actor_type: "agent",
          actor_id: "pending",
        },
        produced_for: seed.produced_for,
        routing: null,
        sources: [],
        graph_trace: [],
        graph_trace_alternates: [],
        derived_from_artifact_id: seed.derived_from_artifact_id ?? null,
        // Hop 1 of projector build plan
        // (docs/plans/projector-build-plan.md commit 0eda9f7) — both
        // INTERIM under Decisions 0+1+3 (retire with Restate+topic
        // successor per [[coupled-interim-mechanisms-retire-together]]).
        //
        // durability_status starts `persistence_pending`: the artifact
        // is delivered locally; the cortex-bff Neo4j write is in
        // flight or queued. Transitions to `durable` or
        // `persistence_failed` arrive via Hop 3 (Electric → store).
        durability_status: "persistence_pending",
        // watermark = 0 is the pre-projection SENTINEL: the projector
        // has not yet assigned this artifact a real watermark. Any
        // positive value is server-assigned. See types.ts inline
        // comment on the Artifact.watermark field.
        watermark: 0,
      };
      // Tag every field on the new artifact with `local:create_pending`
      // so the provenance map starts in a known shape. Subsequent
      // updates from Electric or SSE overwrite per-field.
      const provenance: Partial<Record<keyof Artifact, UpdateSource>> = {};
      (Object.keys(artifact) as (keyof Artifact)[]).forEach((k) => {
        provenance[k] = "local:create_pending";
      });
      return {
        artifacts: [...state.artifacts, artifact],
        currentArtifactId: seed.id,
        currentArtifactSetByUser: true,
        isRevealing: true,
        activeTab: "ALL",
        _lastUpdateSource: {
          ...state._lastUpdateSource,
          [seed.id]: provenance,
        },
      };
    }),

  updateArtifact: (id, patch, source) =>
    set((state) => {
      // Record provenance for every field in the patch. Tag-at-source
      // per [[verify-subtle-acceptance-by-inspection]]: the call site
      // knows what it is; a post-hoc tag could lie.
      const prevSource = state._lastUpdateSource[id] ?? {};
      const nextSource: Partial<Record<keyof Artifact, UpdateSource>> = {
        ...prevSource,
      };
      (Object.keys(patch) as (keyof Artifact)[]).forEach((k) => {
        nextSource[k] = source;
      });
      return {
        artifacts: state.artifacts.map((a) =>
          a.id === id
            ? { ...a, ...patch, updated_at: Date.now() }
            : a
        ),
        _lastUpdateSource: {
          ...state._lastUpdateSource,
          [id]: nextSource,
        },
      };
    }),

  // One row = a batch of one: the merge lives in applyElectricOps and is NOT forked.
  electricUpsertArtifact: (artifact) => get().electricApplyBatch([{ kind: "upsert", artifact }]),

  electricApplyBatch: (ops) =>
    set((state) => {
      // Flag off: byte-identical to before. On: the feed is summary columns, and a live row below
      // the `/answers` frontier waits for its page.
      if (!isFeatureEnabled("answerSummaries")) return applyElectricOps(state, ops);
      const held = new Set(state.artifacts.map((a) => a.id));
      return applyElectricOps(state, filterLiveOps(ops, state.answerPaging.frontier, held), { summaries: true });
    }),

  applyAnswersPage: (page, q) =>
    set((state) => {
      const held = new Set(state.artifacts.map((a) => a.id));
      const fresh = page.items.filter((it) => !held.has(it.id));
      const sources = { ...state._lastUpdateSource };
      for (const it of fresh) {
        sources[it.id] = Object.fromEntries(
          Object.keys(summaryToArtifact(it)).map((k) => [k, "rest:answers" as UpdateSource]),
        );
      }
      const subjects = { ...state.subjects };
      for (const it of page.items) if (it.subject) subjects[it.id] = it.subject;
      const prev = q === null ? state.answerPaging : (state.answerSearch?.q === q ? state.answerSearch : INITIAL_ANSWER_PAGING);
      const oldest = page.items.reduce((m, it) => Math.min(m, it.ts), prev.frontier ?? Infinity);
      const loaded = prev.loaded + page.items.length + page.dropped;
      const next: AnswerPaging = {
        status: "loaded",
        loaded,
        // An empty page ends the list however large `total` claims to be (rows archived since).
        total: page.items.length + page.dropped === 0 ? loaded : page.total,
        nextPage: page.page + 1,
        frontier: Number.isFinite(oldest) ? oldest : prev.frontier,
      };
      const artifacts = fresh.length ? [...state.artifacts, ...fresh.map(summaryToArtifact)] : state.artifacts;
      if (q === null) return { artifacts, subjects, _lastUpdateSource: sources, answerPaging: next };
      const ids = [...(state.answerSearch?.q === q ? state.answerSearch.ids : [])];
      for (const it of page.items) if (!ids.includes(it.id)) ids.push(it.id);
      return { artifacts, subjects, _lastUpdateSource: sources, answerSearch: { ...next, q, ids } };
    }),

  setBodyState: (id, bodyState) => set((state) => ({ bodies: { ...state.bodies, [id]: bodyState } })),

  applyAnswerBody: (id, body) => {
    get().updateArtifact(
      id,
      { rendered_output: body.rendered_output, routing: body.routing, resolved_intent: body.resolved_intent },
      "rest:answers_body",
    );
    get().setBodyState(id, "loaded");
    const controls = readControls(body.controls);
    if (controls) set((state) => ({ controls: { ...state.controls, [id]: controls } }));
  },

  patchRerun: (cardId, patch) =>
    set((state) => ({ rerun: { ...state.rerun, [cardId]: { ...(state.rerun[cardId] ?? IDLE_RERUN), ...patch } } })),

  addRerunStub: (newId, ofId) =>
    set((state) => {
      const prior = state.artifacts.find((a) => a.id === ofId);
      const rerunOf = { ...state.rerunOf, [newId]: ofId };
      if (state.artifacts.some((a) => a.id === newId)) return { rerunOf };
      // A summary row, as `applyAnswersPage` adds one; the end event carries no title, so the
      // question is carried from the answer it re-ran.
      const stub = summaryToArtifact({
        id: newId,
        ts: Date.now(),
        title: prior?.question_text ?? "",
        summary: prior?.summary || null,
        type: null,
        status: prior?.status ?? "complete",
        subject: state.subjects[ofId] ?? null,
        archived: false,
      });
      return { rerunOf, artifacts: [...state.artifacts, stub] };
    }),

  moveRerunCard: (fromId, toId, patch) =>
    set((state) => {
      const { [fromId]: moved, ...rest } = state.rerun;
      return {
        rerun: { ...rest, [toId]: { ...(moved ?? IDLE_RERUN), ...patch } },
        ...(state.currentArtifactId === fromId ? { currentArtifactId: toId } : {}),
      };
    }),

  setCanvasSettings: (canvasId, patch) =>
    set((state) => ({
      canvasSettings: {
        ...state.canvasSettings,
        [canvasId]: { ...(state.canvasSettings[canvasId] ?? { settings: [], settingVersion: 0, latestAdmitted: 0 }), ...patch },
      },
    })),

  setCanvasIdOf: (answerId, canvasId) => set((state) => ({ canvasIdOf: { ...state.canvasIdOf, [answerId]: canvasId } })),

  setCanvasCard: (key, cardState) =>
    set((state) => {
      const { [key]: _gone, ...rest } = state.canvasCard;
      return { canvasCard: cardState ? { ...rest, [key]: cardState } : rest };
    }),

  setCanvasRun: (canvasId, run) =>
    set((state) => {
      const { [canvasId]: _gone, ...rest } = state.canvasRun;
      return { canvasRun: run ? { ...rest, [canvasId]: run } : rest };
    }),

  landCanvasCard: (canvasId, version, answerId, outcome) =>
    set((state) => {
      const run = state.canvasRun[canvasId];
      if (!run || run.version !== version) return {};
      return { canvasRun: { ...state.canvasRun, [canvasId]: { ...run, landed: { ...run.landed, [answerId]: outcome } } } };
    }),

  setCanvasCards: (canvasId, ids) => set((state) => ({ canvasCards: { ...state.canvasCards, [canvasId]: ids } })),

  setAnswerPaging: (patch) => set((state) => ({ answerPaging: { ...state.answerPaging, ...patch } })),

  setAnswerSearch: (answerSearch) => set({ answerSearch }),

  removeArtifact: (id) =>
    set((state) => {
      if (!state.artifacts.some((a) => a.id === id)) return {};
      const artifacts = state.artifacts.filter((a) => a.id !== id);
      const wasCurrent = state.currentArtifactId === id;
      // Drop provenance for the removed row.
      const _lastUpdateSource = { ...state._lastUpdateSource };
      delete _lastUpdateSource[id];
      return {
        artifacts,
        _lastUpdateSource,
        ...(wasCurrent
          ? { currentArtifactId: null, currentArtifactSetByUser: false }
          : {}),
      };
    }),

  reconcileTaskArtifacts: (taskArtifacts) =>
    set((state) => {
      const incoming = new Map(taskArtifacts.map((t) => [t.id, t]));
      const existingTasks = new Map(
        state.artifacts
          .filter((a) => a.id.startsWith(TASK_ARTIFACT_PREFIX))
          .map((a) => [a.id, a] as const)
      );

      // Build the reconciled task-artifacts, REUSING the existing object whenever
      // a task's content is unchanged — so a re-delivered identical task (Electric
      // poll) produces the SAME references and no re-render, and an in-progress
      // review edit survives. Only genuinely-changed tasks get a fresh object.
      let changed = existingTasks.size !== incoming.size;
      const merged = taskArtifacts.map((t) => {
        const prev = existingTasks.get(t.id);
        // Preserve a lazy-fetched review batch across a task-state update.
        const next =
          prev && prev.rendered_output && !t.rendered_output
            ? { ...t, rendered_output: prev.rendered_output }
            : t;
        if (prev && taskArtifactContentEqual(prev, next)) return prev;
        changed = true;
        return next;
      });

      // Nothing changed (and none removed) -> no state update at all (no churn).
      if (!changed) return {};

      const answers = state.artifacts.filter(
        (a) => !a.id.startsWith(TASK_ARTIFACT_PREFIX)
      );
      const _lastUpdateSource = { ...state._lastUpdateSource };
      for (const id of existingTasks.keys()) {
        if (!incoming.has(id)) delete _lastUpdateSource[id];
      }
      const currentGone =
        state.currentArtifactId != null &&
        state.currentArtifactId.startsWith(TASK_ARTIFACT_PREFIX) &&
        !incoming.has(state.currentArtifactId);
      return {
        artifacts: [...answers, ...merged],
        _lastUpdateSource,
        ...(currentGone
          ? { currentArtifactId: null, currentArtifactSetByUser: false }
          : {}),
      };
    }),

  reconcileIngestArtifacts: (ingestArtifacts, renamed = {}) =>
    set((state) => {
      const incoming = new Map(ingestArtifacts.map((t) => [t.id, t]));
      const existing = new Map(
        state.artifacts
          .filter((a) => a.id.startsWith(INGEST_ARTIFACT_PREFIX))
          .map((a) => [a.id, a] as const)
      );
      let changed = existing.size !== incoming.size;
      const merged = ingestArtifacts.map((t) => {
        const prev = existing.get(t.id);
        if (prev && ingestArtifactContentEqual(prev, t)) return prev;
        changed = true;
        return t;
      });
      if (!changed) return {};
      const others = state.artifacts.filter((a) => !a.id.startsWith(INGEST_ARTIFACT_PREFIX));
      const _lastUpdateSource = { ...state._lastUpdateSource };
      for (const id of existing.keys()) {
        if (!incoming.has(id)) delete _lastUpdateSource[id];
      }
      const current = state.currentArtifactId;
      const movedTo =
        current != null && !incoming.has(current) && incoming.has(renamed[current] ?? "")
          ? renamed[current]
          : null;
      const currentGone =
        current != null &&
        current.startsWith(INGEST_ARTIFACT_PREFIX) &&
        !incoming.has(current) &&
        movedTo == null;
      return {
        artifacts: [...others, ...merged],
        _lastUpdateSource,
        ...(movedTo ? { currentArtifactId: movedTo } : {}),
        ...(currentGone
          ? { currentArtifactId: null, currentArtifactSetByUser: false }
          : {}),
      };
    }),

  setCurrentArtifact: (id) =>
    set({ currentArtifactId: id, currentArtifactSetByUser: true }),

  setActiveTab: (tab) => set({ activeTab: tab }),

  openInspector: (nodeId) =>
    set({ inspectedNodeId: nodeId, isInspectorOpen: true }),

  closeInspector: () =>
    set({ inspectedNodeId: null, isInspectorOpen: false }),

  clearCanvas: () =>
    set({
      artifacts: [],
      currentArtifactId: null,
      currentArtifactSetByUser: false,
      isRevealing: false,
      activeTab: "ALL",
      isInspectorOpen: false,
      inspectedNodeId: null,
      _lastUpdateSource: {},
      bodies: {},
      controls: {},
      rerunOf: {},
      rerun: {},
      canvasIdOf: {},
      canvasSettings: {},
      canvasCard: {},
      canvasRun: {},
      canvasCards: {},
      subjects: {},
      answerPaging: INITIAL_ANSWER_PAGING,
      answerSearch: null,
    }),
}));

/**
 * Stable empty references for the derived selectors below.
 *
 * Zustand compares selector results by reference (Object.is). Returning
 * a fresh `[]` or `{}` literal on each call would tell Zustand "the
 * value changed" on every store mutation, even unrelated mutations,
 * which triggers a re-render → re-select → fresh literal → loop. The
 * symptom is "Maximum update depth exceeded" + "getSnapshot should be
 * cached" — exactly what Phase 2 inspection caught on first dev-server
 * boot (HUD components mounted with no current artifact, hit the
 * empty branch, infinite loop, blank screen).
 *
 * Fix: hoist stable EMPTY constants and return THOSE when the value
 * is logically empty. Same reference across calls → Zustand sees
 * "unchanged" → no spurious re-render.
 *
 * Discipline: any future selector here that defaults to an empty
 * collection MUST use a hoisted constant, not a literal. The literal
 * is the trap.
 */
const EMPTY_SOURCES: Source[] = [];
const EMPTY_GRAPH_TRACE: GraphTraceNode[] = [];
const EMPTY_GRAPH_ALTERNATES: GraphTraceNode[] = [];

/**
 * Derived selector — the currently-foregrounded artifact, or null if
 * none. Used by HUD components (`HowThisWasRead`, `SourcesTrail`,
 * `GraphTrace`) to read per-current-artifact instead of from a
 * per-turn singleton in `useInterviewStore`.
 *
 * Equivalent to writing the inline find each time, but factored here
 * so the read shape is published from one place — closes the class
 * `[[ui-contract-assumed-not-published]]` names for the canvas
 * artifact view-model.
 *
 * Stability: returns `null` (literal singleton) on no-current,
 * otherwise the artifact object reference from the array (which is
 * stable until `updateArtifact` patches it). Both branches return
 * referentially-stable values; no infinite-loop risk.
 */
export function useCurrentArtifact(): Artifact | null {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return null;
    return s.artifacts.find((a) => a.id === id) ?? null;
  });
}

/** Convenience: the current artifact's routing, or null. */
export function useCurrentRouting(): RouteDecision | null {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return null;
    return s.artifacts.find((a) => a.id === id)?.routing ?? null;
  });
}

/** Convenience: the current artifact's sources, or stable empty array. */
export function useCurrentSources(): Source[] {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return EMPTY_SOURCES;
    const found = s.artifacts.find((a) => a.id === id)?.sources;
    return found ?? EMPTY_SOURCES;
  });
}

/** The current artifact's notice-parts provenance (SSE-held), or null when absent. */
export function useCurrentSourceProvenance(): SourcesProvenance | null {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return null;
    return s.artifacts.find((a) => a.id === id)?.source_provenance ?? null;
  });
}

/** Convenience: the current artifact's verb-leg alternates (branches not
 *  taken), or stable empty array. Consumed by the decision-path diagram. */
export function useCurrentGraphAlternates(): GraphTraceNode[] {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return EMPTY_GRAPH_ALTERNATES;
    const found = s.artifacts.find((a) => a.id === id)?.graph_trace_alternates;
    return found ?? EMPTY_GRAPH_ALTERNATES;
  });
}

/** Convenience: the current artifact's graph trace, or stable empty array. */
export function useCurrentGraphTrace(): GraphTraceNode[] {
  return useCanvasStore((s) => {
    const id = s.currentArtifactId;
    if (!id) return EMPTY_GRAPH_TRACE;
    const found = s.artifacts.find((a) => a.id === id)?.graph_trace;
    return found ?? EMPTY_GRAPH_TRACE;
  });
}

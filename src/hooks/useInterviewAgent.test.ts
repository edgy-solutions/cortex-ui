import { readFileSync } from "node:fs";
import { routeDecision } from "@/lib/routeDecision";
import path from "node:path";
/**
 * CHARACTERIZATION of the SSE interview turn.
 *
 * Two properties dominate this file and neither is "the events are handled".
 *
 * The first: after Hop 3 most of these handlers DELIBERATELY DO NOTHING to the artifact.
 * routing / sources / graph_trace / rendered_output / status / durability_status /
 * watermark / produced_by / resolved_intent belong to Electric, and an SSE handler that
 * "helpfully" writes one back is not a small regression — it re-creates two writers for one
 * field. A no-op with no test is indistinguishable from an omission, so every no-op below is
 * pinned by BOTH the value and the store's provenance tag: restoring the write flips
 * `local:create_pending` to `sse:*` and this file goes red.
 *
 * The second: the turn's live feedback lands BEFORE the transport is awaited, and green is
 * never manufactured. `done` requires a positive completion signal; a stream that ends
 * without one yields `incomplete`, which is the whole point of the third state.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Artifact, StreamEvent } from "@/api/types";
import { NOTICE_PARTS_SOURCES_EVENT } from "@/lib/noticePartsSourcesFixture";
import { useInterviewStore } from "@/store/useInterviewStore";
import { useCanvasStore, ELECTRIC_COVERED_FIELDS } from "@/store/useCanvasStore";
import { isMockGroundingEnabled } from "@/lib/mockGroundingEmitter";
import { lineageClaimVerdict, type LineageBearingBody } from "@/api/answeringArtifact";
import { usePersonaStore } from "@/store/usePersonaStore";
import { sendReadiness } from "@/lib/sendReadiness";

const MOCK_KEY = "cortex-mock-grounding";
import { useInterviewAgent } from "./useInterviewAgent";

/**
 * The transport is the ONLY boundary mocked. Everything below the hook — both Zustand
 * stores, the upsert-by-kind dispatch, the priming — is the real code, because the
 * behaviour under characterization is the composition, not the hook in isolation.
 */
const transport = vi.hoisted(() => ({
  calls: 0,
  request: null as Record<string, unknown> | null,
  onEvent: null as ((e: unknown) => void) | null,
  signal: null as AbortSignal | null,
  settle: null as { resolve: () => void; reject: (e: unknown) => void } | null,
  /** Fires INSIDE the transport call, before the hook awaits it. */
  onCall: null as (() => void) | null,
}));

vi.mock("@/api/client", () => ({
  streamInterviewResponse: (
    request: Record<string, unknown>,
    onEvent: (e: unknown) => void,
    signal?: AbortSignal,
  ) =>
    new Promise<void>((resolve, reject) => {
      transport.calls += 1;
      transport.request = request;
      transport.onEvent = onEvent;
      transport.signal = signal ?? null;
      transport.settle = { resolve, reject };
      transport.onCall?.();
    }),
  healthCheck: async () => true,
}));

const QUERY = "who owns the alpha dashboard?";

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }) },
    children,
  );

const mount = () => renderHook(() => useInterviewAgent(), { wrapper });

/** react-query defers mutationFn by a few microtasks; nothing here uses timers. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

async function startTurn(
  r: ReturnType<typeof mount>,
  text: string = QUERY,
): Promise<void> {
  await act(async () => {
    r.result.current.sendMessage(text);
    await flush();
  });
}

const emit = (e: StreamEvent) => {
  act(() => {
    transport.onEvent!(e);
  });
};

/** Close the transport and wait for react-query to leave `pending`. */
async function finishTurn(r: ReturnType<typeof mount>): Promise<void> {
  await act(async () => {
    transport.settle!.resolve();
    await flush();
  });
  await waitFor(() => expect(r.result.current.isProcessing).toBe(false));
}

const messages = () => useInterviewStore.getState().messages;
const agentMsg = () => messages().filter((m) => m.role === "agent").at(-1)!;
const steps = () => agentMsg().thinkingSteps ?? [];
const statusOf = (kind: string) => steps().find((s) => s.kind === kind)?.status;
const artifacts = () => useCanvasStore.getState().artifacts;
const artifact = () => artifacts().at(-1)!;
const provenance = (id: string) => useCanvasStore.getState()._lastUpdateSource[id] ?? {};

beforeEach(() => {
  // A LOADED matrix with no cells: a send is ready, with no cell (ruling 2026-11-16).
  usePersonaStore.setState({ entitlements: { user_id: "u", source: "topaz", default: null, cells: [] }, entitlementsError: null, entitlementsLoading: false, selectedPersona: null, selectedDomains: [] } as never);
  window.localStorage.clear();
  window.sessionStorage.clear();
  useInterviewStore.getState().reset();
  useCanvasStore.getState().clearCanvas();
  transport.calls = 0;
  transport.request = null;
  transport.onEvent = null;
  transport.signal = null;
  transport.settle = null;
  transport.onCall = null;
});

describe("useInterviewAgent — turn start", () => {
  it("MOCK GROUNDING IS OFF — otherwise every test below characterizes the emitter", () => {
    // isMockGroundingEnabled() short-circuits the whole real path: no transport call, a
    // client-side timeline, and direct canvas writes tagged `mock-grounding`. If this flips
    // on (a stray localStorage key, a VITE_ var in a CI env file) the no-op pins below would
    // still pass while asserting nothing about the production path.
    expect(isMockGroundingEnabled()).toBe(false);
  });

  it("user message, agent placeholder, pending artifact and 5 primed stages land BEFORE the transport is awaited", async () => {
    // The freeze investigation's actual question: does pressing Enter produce visible state
    // without waiting on the network? The snapshot is taken INSIDE the transport call, so it
    // cannot be satisfied by anything the stream later delivers.
    const r = mount();
    const cap = { at: null as null | ReturnType<typeof snapshot> };
    const snapshot = () => ({
      roles: messages().map((m) => m.role),
      userText: messages().find((m) => m.role === "user")?.content,
      agentStreaming: messages().find((m) => m.role === "agent")?.isStreaming,
      stepCount: (messages().find((m) => m.role === "agent")?.thinkingSteps ?? []).length,
      artifactCount: artifacts().length,
      artifactQuestion: artifacts()[0]?.question_text,
    });
    transport.onCall = () => {
      cap.at = snapshot();
    };

    await startTurn(r);

    expect(transport.calls).toBe(1);
    expect(cap.at).not.toBeNull();
    expect(cap.at!.roles).toEqual(["user", "agent"]);
    expect(cap.at!.userText).toBe(QUERY);
    expect(cap.at!.agentStreaming).toBe(true);
    expect(cap.at!.stepCount).toBe(5);
    expect(cap.at!.artifactCount).toBe(1);
    expect(cap.at!.artifactQuestion).toBe(QUERY);
  });

  it("primes exactly the 5 pipeline stages — first `loading`, the rest `pending`", async () => {
    // "The panel never appears empty" is load-bearing perceived responsiveness. Seeding all
    // five as `pending` would show no motion; seeding all as `loading` would claim work that
    // has not started.
    const r = mount();
    await startTurn(r);

    expect(steps().map((s) => s.kind)).toEqual([
      "understanding",
      "locating",
      "choosing_action",
      "retrieving",
      "composing",
    ]);
    expect(steps().map((s) => s.status)).toEqual([
      "loading",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
  });

  it("the request carries the SAME artifact_id as the local pending row", async () => {
    // Electric merges the server row into the local pending row BY ID. A freshly-minted id
    // on the request would leave the user staring at an empty pending artifact while the
    // real one sits unviewed in the collection.
    const r = mount();
    await startTurn(r);

    expect(transport.request!.artifact_id).toBe(artifact().id);
    expect(transport.request!.message).toBe(QUERY);
  });

  it("omits active_persona / active_domains when the caller has no entitlement matrix", async () => {
    // Sending an empty selection is NOT the same as sending nothing: cortex-bff falls back
    // to the JWT-claim path only when the fields are absent.
    const r = mount();
    await startTurn(r);

    expect("active_persona" in transport.request!).toBe(false);
    expect("active_domains" in transport.request!).toBe(false);
  });

  it("a second Enter while a turn is in flight is DROPPED, not queued", async () => {
    // The freeze report's neighbour symptom. The guard is `mutation.isPending`, which stays
    // true for the whole stream — so the second keystroke produces no user message at all.
    const r = mount();
    await startTurn(r, "first");
    let went: boolean | { notSent: string } | undefined;
    await act(async () => {
      went = r.result.current.sendMessage("second");
      await flush();
    });

    expect(transport.calls).toBe(1);
    expect(messages().filter((m) => m.role === "user").map((m) => m.content)).toEqual(["first"]);
    // AND IT SAYS SO. Dropping the turn is right; dropping it silently is what let a menu card
    // lock itself on a pick that never left. The caller's only way to know is this return.
    expect(went, "the drop was not reported to the caller").toBe(false);
  });

  it("an empty phrase is not a turn, and the caller is told", async () => {
    // The other early return, and the one the 2026-09-26 walk came through: a BIND sends the
    // ask's `sub_query` as the whole phrase, the producer's refusal projection carries none, so
    // the turn arrived here empty. `false` is what makes that visible one layer up.
    const r = mount();
    let went: boolean | { notSent: string } | undefined;
    await act(async () => {
      went = r.result.current.sendMessage("   ");
      await flush();
    });

    expect(transport.calls).toBe(0);
    expect(messages().filter((m) => m.role === "user")).toEqual([]);
    expect(went, "an empty phrase was reported as sent").toBe(false);
  });

  it("a turn that DOES go out reports that it went", async () => {
    // The near side. A `sendMessage` that returned false unconditionally would satisfy both
    // cases above and block every answer in the app while reporting a reason that is not true.
    const r = mount();
    let went: boolean | { notSent: string } | undefined;
    await act(async () => {
      went = r.result.current.sendMessage("first");
      await flush();
    });

    expect(transport.calls).toBe(1);
    expect(went).toBe(true);
  });

  it("cancelStream aborts the signal the transport was handed — not a detached one", async () => {
    // The hook keeps ONE AbortController per turn in a ref. A cancel that minted a fresh
    // controller (or aborted after the ref was reassigned) would leave the real stream open
    // and the surface would keep mutating after the user stopped it.
    const r = mount();
    await startTurn(r);
    expect(transport.signal!.aborted).toBe(false);

    act(() => r.result.current.cancelStream());

    expect(transport.signal!.aborted).toBe(true);
  });

  it("a new turn wipes per-turn UI grounding but NEVER a prior artifact", async () => {
    // The canvas-overwrite class. Binding chips are per-turn accumulators; artifacts are
    // durable rows. Resetting the collection here is the regression this pins shut.
    const r = mount();
    await startTurn(r, "first");
    emit({ type: "context_update", contextType: "bindings", data: ["urn:x:alpha"] });
    expect(useInterviewStore.getState().dataBindings).toHaveLength(1);
    emit({ type: "stream_end" });
    await finishTurn(r);

    await startTurn(r, "second");

    expect(artifacts()).toHaveLength(2);
    expect(artifacts().map((a) => a.question_text)).toEqual(["first", "second"]);
    expect(useInterviewStore.getState().dataBindings).toEqual([]);
    expect(useInterviewStore.getState().accessDenial).toBeNull();
  });
});

describe("useInterviewAgent — the Hop 3 no-ops (deliberate, not omissions)", () => {
  const ELECTRIC_ONLY_EVENTS: StreamEvent[] = [
    {
      type: "route_decision",
      decision: routeDecision({
        about: { label: "Catalog Asset", uri: "urn:x:Dataset", confidence: 0.9 },
        action: {
          label: "Look up ownership",
          iri: "mesh:lookupOwnership",
          confidence: 0.9,
          classify_called: true,
          candidate_count: 1,
        },
        handled_by: {
          engine_name: "Engine A",
          provider: "engine_a_lookup_ownership",
          endpoint_url: "http://engine-a:8081/analyze",
        },
      }),
    },
    {
      type: "sources",
      sources: [{ type: "catalog_asset", label: "Alpha", uri: "urn:x:alpha", relevance: 1 }],
    },
    {
      type: "graph_trace",
      nodes: [{ uri: "urn:x:Dataset", label: "Dataset", role: "resolved_subject", hops: 0 }],
      alternates: [{ uri: "urn:x:Other", label: "Other", role: "resolved_subject", hops: 1 }],
    },
    { type: "final_payload", payload: { components: [] } as never },
  ];

  it("route_decision does NOT write routing / produced_by / resolved_intent", async () => {
    // Pre-Hop-3 this handler refined produced_by off the pending sentinel. The sentinel
    // surviving the event IS the passing condition now — Electric carries the refinement.
    const r = mount();
    await startTurn(r);
    emit(ELECTRIC_ONLY_EVENTS[0]);

    expect(artifact().routing).toBeNull();
    expect(artifact().produced_by.actor_id).toBe("pending");
    expect(artifact().resolved_intent).toEqual({});
    expect(provenance(artifact().id).routing).toBe("local:create_pending");
    expect(provenance(artifact().id).produced_by).toBe("local:create_pending");
  });

  it("sources does NOT write sources", async () => {
    const r = mount();
    await startTurn(r);
    emit(ELECTRIC_ONLY_EVENTS[1]);

    expect(artifact().sources).toEqual([]);
    expect(provenance(artifact().id).sources).toBe("local:create_pending");
  });

  it("sources carrying notice-parts provenance writes source_provenance, still NOT sources", async () => {
    const r = mount();
    await startTurn(r);
    emit({
      type: "sources",
      sources: NOTICE_PARTS_SOURCES_EVENT.sources as never,
      provenance_floor: NOTICE_PARTS_SOURCES_EVENT.provenance_floor as never,
    });

    expect(artifact().sources).toEqual([]);
    expect(provenance(artifact().id).sources).toBe("local:create_pending");
    expect(provenance(artifact().id).source_provenance).toBe("sse:sources");
    expect(artifact().source_provenance?.floor?.obtained_via).toBe("user-drop");
    expect(Object.keys(artifact().source_provenance!.by_uri)).toHaveLength(2);
  });

  it("graph_trace does NOT write graph_trace", async () => {
    const r = mount();
    await startTurn(r);
    emit(ELECTRIC_ONLY_EVENTS[2]);

    expect(artifact().graph_trace).toEqual([]);
    expect(artifact().graph_trace_alternates).toEqual([]);
    expect(provenance(artifact().id).graph_trace).toBe("local:create_pending");
  });

  it("final_payload does NOT write rendered_output or flip status to complete", async () => {
    // The payload arriving is not the substrate agreeing it was persisted. Writing
    // status=complete here would show a durable-looking answer the writer never confirmed.
    const r = mount();
    await startTurn(r);
    emit(ELECTRIC_ONLY_EVENTS[3]);

    expect(artifact().rendered_output).toBeNull();
    expect(artifact().status).toBe("pending");
    expect(artifact().durability_status).toBe("persistence_pending");
    expect(provenance(artifact().id).rendered_output).toBe("local:create_pending");
    expect(provenance(artifact().id).status).toBe("local:create_pending");
  });

  it("pipeline_error does NOT mark the artifact failed — only the HUD row", async () => {
    // Two paths, two concerns: the stage row is an SSE-side HUD fact, the artifact's
    // terminal state is the Hop 1 writer's decision delivered over Electric.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_error", kind: "retrieving", message: "engine timeout", cause: "c", failed_step: "s", trace_id: "t" });

    expect(statusOf("retrieving")).toBe("error");
    // Kept on the turn that owns this artifact, which is where the failure card looks for it.
    expect(messages().find((m) => m.artifactId === artifact().id)?.pipelineError).toEqual({
      message: "engine timeout", cause: "c", failedStep: "s", traceId: "t",
    });
    expect(artifact().status).toBe("pending");
    expect(provenance(artifact().id).status).toBe("local:create_pending");
  });

  it("stream_end does NOT finalize the artifact — pending is the honest resting state", async () => {
    // Pre-Hop-3 stream_end forced pending→complete as "honest finalization". It is now the
    // opposite: the UI does not know whether the write landed, so it does not say.
    const r = mount();
    await startTurn(r);
    emit({ type: "stream_end" });

    expect(artifact().status).toBe("pending");
    expect(artifact().durability_status).toBe("persistence_pending");
    expect(artifact().watermark).toBe(0);
    expect(provenance(artifact().id).status).toBe("local:create_pending");
  });

  it("a dead transport leaves the artifact PENDING — it is never forced to failed", async () => {
    // A stuck-pending artifact is honest about what the client knows (it never heard back).
    // Forcing status=failed would assert a substrate outcome the client never observed.
    const r = mount();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await startTurn(r);
    await act(async () => {
      transport.settle!.reject(new Error("NETWORK_OR_BACKEND_UNREACHABLE"));
      await flush();
    });
    await waitFor(() => expect(r.result.current.error).toBeTruthy());
    logged.mockRestore();

    expect(agentMsg().error).toBe("NETWORK_OR_BACKEND_UNREACHABLE");
    expect(agentMsg().isStreaming).toBe(false);
    expect(artifact().status).toBe("pending");
    expect(provenance(artifact().id).status).toBe("local:create_pending");
  });

  it("NO Electric-covered field carries an `sse:*` provenance tag after a FULL stream", async () => {
    // The generalized guard, and the reason `updateArtifact` takes a source at all: a
    // re-added SSE write would produce the CORRECT value (Electric writes it too), so value
    // assertions alone cannot see the regression. Only the tag can.
    const r = mount();
    await startTurn(r);
    for (const e of ELECTRIC_ONLY_EVENTS) emit(e);
    emit({ type: "pipeline_stage", kind: "understanding", status: "completed" });
    emit({ type: "pipeline_error", kind: "retrieving", message: "engine timeout" });
    emit({ type: "chat_message", data: { role: "agent", content: "owners are a, b, c" } });
    emit({ type: "stream_end" });

    const tags = provenance(artifact().id);
    // Positive control: an empty provenance map would make the loop below assert nothing.
    expect(Object.keys(tags).length).toBeGreaterThanOrEqual(ELECTRIC_COVERED_FIELDS.length);
    for (const field of ELECTRIC_COVERED_FIELDS) {
      expect(tags[field], `${field} was written by ${tags[field]}`).toBe("local:create_pending");
    }
  });
});

describe("useInterviewAgent — stream_end never manufactures green", () => {
  it("marks unconfirmed stages `incomplete`, NEVER `done`", async () => {
    // The one place the UI used to fabricate a completion signal. Under silent degrade the
    // gateway ends the stream with no error AND no completed events for stages 2-5; the old
    // markAllStepsDone painted them all green. Catastrophic false positive.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "understanding", status: "completed" });
    emit({ type: "pipeline_stage", kind: "locating", status: "started" });
    emit({ type: "stream_end" });

    expect(steps().map((s) => s.status)).toEqual([
      "done", // positive completion signal — preserved
      "incomplete", // was loading, never completed
      "incomplete",
      "incomplete",
      "incomplete",
    ]);
    expect(steps().filter((s) => s.status === "done")).toHaveLength(1);
  });

  it("does not downgrade a stage that DID report — done stays done, error stays error", async () => {
    // The other direction. A rule that rewrote every row at stream_end would erase the two
    // states the pipeline actually confirmed.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "understanding", status: "completed" });
    emit({ type: "pipeline_stage", kind: "composing", status: "completed" });
    emit({ type: "pipeline_error", kind: "retrieving", message: "engine timeout" });
    emit({ type: "stream_end" });

    expect(statusOf("understanding")).toBe("done");
    expect(statusOf("composing")).toBe("done");
    expect(statusOf("retrieving")).toBe("error");
    expect(statusOf("locating")).toBe("incomplete");
    expect(statusOf("choosing_action")).toBe("incomplete");
  });

  it("a final_payload does not confirm stages 1-4 — a vacuous answer still ends amber", async () => {
    // The silent-degrade shape: a wholly-degraded run can still emit a final payload. Stage
    // 5 producing output is positive signal for stage 5 only.
    const r = mount();
    await startTurn(r);
    emit({ type: "final_payload", payload: { components: [] } as never });
    emit({ type: "stream_end" });

    expect(steps().map((s) => s.status)).toEqual([
      "incomplete",
      "incomplete",
      "incomplete",
      "incomplete",
      "incomplete",
    ]);
  });

  it("stream_end clears isStreaming and RELEASES the turn — later stage events land nowhere", async () => {
    // The refs are nulled, so a trailing pipeline_stage after the terminator cannot revive
    // the finished turn's rows. Trailing steps are non-fatal, and silent.
    const r = mount();
    await startTurn(r);
    emit({ type: "stream_end" });
    expect(agentMsg().isStreaming).toBe(false);

    emit({ type: "pipeline_stage", kind: "locating", status: "completed" });
    expect(statusOf("locating")).toBe("incomplete");
  });

  it("context_update STILL applies after stream_end — it is the one handler with no agent-message guard", async () => {
    // Event-ordering tolerance, characterized as it actually is: binding chips are
    // agent-message-independent, so they flow whether or not a turn owns them.
    const r = mount();
    await startTurn(r);
    emit({ type: "stream_end" });
    // The `ontology` kind is ignored on purpose (architect ruling 2026-12-04): it changes nothing.
    const before = useInterviewStore.getState();
    emit({ type: "context_update", contextType: "ontology", data: ["Dataset"] });
    expect(useInterviewStore.getState()).toBe(before);
    expect("ontologyTerms" in useInterviewStore.getState()).toBe(false);
    emit({ type: "context_update", contextType: "bindings", data: ["urn:x:alpha"] });

    expect(useInterviewStore.getState().dataBindings.map((b) => b.model)).toEqual(["urn:x:alpha"]);
  });
});

describe("useInterviewAgent — pipeline_stage mapping", () => {
  it("completed→done, failed→error, everything else→loading", async () => {
    // `started` is not the only non-terminal value the gateway may send; anything unknown
    // reads as "in progress", never as success.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "understanding", status: "completed" });
    emit({ type: "pipeline_stage", kind: "locating", status: "failed" });
    emit({ type: "pipeline_stage", kind: "retrieving", status: "started" });

    expect(statusOf("understanding")).toBe("done");
    expect(statusOf("locating")).toBe("error");
    expect(statusOf("retrieving")).toBe("loading");
  });

  it("repeated `started` for one kind COLLAPSES to a single row", async () => {
    // The 10-second-heartbeat accumulation bug: each emission used to append. Identity is
    // `kind`, so a retrying stage updates in place instead of growing the panel.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "locating", status: "started", elapsed_ms: 10 });
    emit({ type: "pipeline_stage", kind: "locating", status: "started", elapsed_ms: 20 });
    emit({ type: "pipeline_stage", kind: "locating", status: "started", elapsed_ms: 30 });

    expect(steps()).toHaveLength(5);
    expect(steps().filter((s) => s.kind === "locating")).toHaveLength(1);
    expect(steps().find((s) => s.kind === "locating")?.elapsedMs).toBe(30);
  });

  it("the label comes from the UI's table, never from the event", async () => {
    // Label is a UI concern and the typed event deliberately carries none — so a stage that
    // arrives before priming still reads as a sentence, not as a kind slug.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "choosing_action", status: "completed" });

    expect(steps().find((s) => s.kind === "choosing_action")?.label).toBe("Choosing how to answer");
  });
});

describe("useInterviewAgent — pipeline_error binding", () => {
  it("binds to event.kind and REPLACES that row's label with the error message", async () => {
    // The failure has to be legible where the user is already looking, which costs the
    // friendly label. Pinned as-is: it is the current contract, not an accident to tidy.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_error", kind: "retrieving", message: "Engine W timed out" });

    const row = steps().find((s) => s.kind === "retrieving")!;
    expect(row.status).toBe("error");
    expect(row.label).toBe("Engine W timed out");
    expect(steps()).toHaveLength(5);
  });

  it("an UNBOUND error falls back to `composing` — it never vanishes", async () => {
    // No kind means the gateway could not attribute the failure. Dropping it would leave the
    // timeline looking merely unfinished instead of failed.
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_error", message: "unattributed failure" });

    expect(statusOf("composing")).toBe("error");
    expect(steps().find((s) => s.kind === "composing")?.label).toBe("unattributed failure");
    expect(steps()).toHaveLength(5);
  });
});

describe("useInterviewAgent — access_denied", () => {
  it("stores the STRUCTURED denial — the fields that key the request-access loop", async () => {
    // A denial is an authorization outcome, not a fault and not an empty result. Collapsing
    // it into a generic error would lose the assets and domain the HITL request is routed by.
    const r = mount();
    await startTurn(r);
    emit({
      type: "access_denied",
      denied_assets: ["urn:x:alpha"],
      subject: "alice",
      domain: "SUSTAINMENT",
      message: "can_read denied",
    });

    expect(useInterviewStore.getState().accessDenial).toEqual({
      denied_assets: ["urn:x:alpha"],
      subject: "alice",
      domain: "SUSTAINMENT",
      message: "can_read denied",
    });
  });

  it("flips the STORE's isProcessing off while the hook still reports processing", async () => {
    // Two different notions of "processing" and the denial moves only one. The surface reads
    // the store (spinner stops, denial renders); the composer reads mutation.isPending and
    // stays disabled until the stream actually ends.
    const r = mount();
    await startTurn(r);
    emit({
      type: "access_denied",
      denied_assets: ["urn:x:alpha"],
      subject: "alice",
      domain: "SUSTAINMENT",
      message: "can_read denied",
    });

    expect(useInterviewStore.getState().isProcessing).toBe(false);
    expect(r.result.current.isProcessing).toBe(true);
  });

  it("is NOT terminal for event processing — later events still mutate the turn", async () => {
    // The turn refs are untouched by the denial, so the stream keeps driving the HUD after
    // the surface has already flipped to access-denied.
    const r = mount();
    await startTurn(r);
    emit({
      type: "access_denied",
      denied_assets: ["urn:x:alpha"],
      subject: "alice",
      domain: "SUSTAINMENT",
      message: "can_read denied",
    });
    emit({ type: "pipeline_stage", kind: "locating", status: "completed" });

    expect(statusOf("locating")).toBe("done");
  });
});

describe("useInterviewAgent — chat layer vs artifact layer", () => {
  it("chat_message writes the agent text and marks NO stage done", async () => {
    // Text arriving means synthesis produced something, not that stages 1-4 succeeded.
    const r = mount();
    await startTurn(r);
    emit({ type: "chat_message", data: { role: "agent", content: "owners are a, b, c" } });

    expect(agentMsg().content).toBe("owners are a, b, c");
    expect(agentMsg().isStreaming).toBe(false);
    expect(steps().map((s) => s.status)).toEqual([
      "loading",
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
  });

  it("final_payload OVERWRITES the chat text with a receipt — the answer body is the canvas's", async () => {
    // The message becomes a pointer, not a copy of rendered_output. The number is the
    // artifact's 1-based position in the collection at receipt time.
    //
    // This pins a CONTRACT, not a defect — it reads like data loss and is not. The prose
    // from `chat_message` is destroyed here, but nothing displays it: the only renderer of
    // `message.content` is MessageBubble, which the answer-first redesign left unmounted
    // (see NeuralStream.tsx). The surface reads the ARTIFACT via Electric — `answerSummary`
    // takes the backend-composed headline, the body renders from `rendered_output`. The
    // chat message degrading to a receipt is the design, so do not "fix" this overwrite.
    //
    // Latent-with-trigger, and the reason this comment exists: it is safe only because a
    // component is dead. Revive the conversation thread and the overwrite becomes real —
    // the answer prose would vanish at the last event of every turn. If that thread ever
    // comes back, this test is the place the question surfaces.
    const r = mount();
    await startTurn(r);
    emit({ type: "chat_message", data: { role: "agent", content: "owners are a, b, c" } });
    emit({ type: "final_payload", payload: { components: [] } as never });

    expect(agentMsg().content).toBe("Artifact #1 deployed to Canvas.");
    expect(agentMsg().isReceipt).toBe(true);
    expect(agentMsg().isStreaming).toBe(false);
  });

  it("ui_payload is the SAME handler as final_payload — not a lesser one", async () => {
    // They share a case. A future divergence that only patches `final_payload` would leave
    // the streaming-preview path silently different.
    const r = mount();
    await startTurn(r);
    emit({ type: "ui_payload", payload: { components: [] } as never });

    expect(agentMsg().content).toBe("Artifact #1 deployed to Canvas.");
    expect(agentMsg().isReceipt).toBe(true);
  });
});

describe("useInterviewAgent — event admission", () => {
  it("EVERY StreamEvent member is in `isAlwaysAllowed`, so the no-agent-message guard is unreachable", () => {
    // Characterizing the guard as it stands: `if (!agentId && !isAlwaysAllowed) return;`
    // cannot fire for any event the contract can produce. A new event type added to
    // types.ts but NOT to the list would make that guard live for the first time — which is
    // a real behaviour change (silent drop before the agent message exists), so it should
    // be a decision, not a discovery. This goes red on that day, in both directions.
    const typesSrc = readFileSync(path.join(__dirname, "../api/types.ts"), "utf8");
    const hookSrc = readFileSync(path.join(__dirname, "./useInterviewAgent.ts"), "utf8");

    const unionStart = typesSrc.indexOf("export type StreamEvent =");
    const union = typesSrc.slice(unionStart, typesSrc.indexOf("\nexport ", unionStart + 1));
    const declared = new Set([...union.matchAll(/type: "(\w+)"/g)].map((m) => m[1]));

    const guardStart = hookSrc.indexOf("const isAlwaysAllowed =");
    const guard = hookSrc.slice(guardStart, hookSrc.indexOf(";", guardStart));
    const admitted = new Set([...guard.matchAll(/event\.type === "(\w+)"/g)].map((m) => m[1]));

    // Positive control: a regex that stopped matching would make the comparison vacuous.
    expect(declared.size).toBeGreaterThanOrEqual(11);
    expect(admitted.size).toBeGreaterThanOrEqual(11);
    expect([...admitted].sort()).toEqual([...declared].sort());
  });
});

/**
 * THE OUTGOING BODY, ASSERTED ON THE BODY — which was available all along.
 *
 * `boundSlots.ts`, `spokenAnswer.ts` and `answeringArtifact.ts` each record that the
 * absent-versus-empty distinction "is not testable in a conditional inside an object literal",
 * and each cites that as the reason the decision was extracted into a function. THE EXTRACTION
 * IS RIGHT AND THE REASON WAS FALSE: this file has captured `transport.request` since before any
 * of them were written, and asserts on it three tests above. What I actually wrote instead were
 * source-text `toContain` guards — the weaker form, chosen because I had recorded that the
 * stronger one did not exist.
 *
 * A RECORDED CONCLUSION ABOUT A TEST DESERVES THE SAME SUSPICION AS THE TEST. Mine sat in three
 * files for a day reading as considered judgement, and its effect was to stop anyone looking for
 * the seal that was one import away. The comments now carry the correction rather than being
 * quietly replaced.
 *
 * What these guard is silent: post the wrong name and the model parses its own field as None,
 * the supervisor sees no pick, and the turn proceeds AS IF THE READER HAD NOT ANSWERED. No 422,
 * no log line.
 */
describe("what an answered ask actually posts", () => {
  const send = async (
    r: ReturnType<typeof mount>,
    ...args: Parameters<ReturnType<typeof mount>["result"]["current"]["sendMessage"]>
  ) => {
    await act(async () => {
      r.result.current.sendMessage(...args);
      await flush();
    });
  };

  it("a PICK rides under `bound_slots`, and never under `slots`", async () => {
    const r = mount();
    await send(r, QUERY, { capability_id: "C4" });
    expect(transport.request!.bound_slots).toEqual({ capability_id: "C4" });
    // `slots` is the name the producer's own Reroute uses, and the one this codebase carries
    // right up to the rename — so its absence is the assertion, not a formality.
    expect(transport.request).not.toHaveProperty("slots");
  });

  it("TYPED WORDS ride under their own two fields, not under bound_slots", async () => {
    // A no-menu ask has nothing to validate a pick against, so `validate_bound_slots` refuses
    // its slot as `no_menu` by design. Routing words through that path would 422 or default.
    const r = mount();
    await send(r, QUERY, undefined, { slot: "capability_id", answer: "Integration Platform" });
    expect(transport.request!.spoken_slot).toBe("capability_id");
    expect(transport.request!.spoken_answer).toBe("Integration Platform");
    expect(transport.request).not.toHaveProperty("bound_slots");
  });

  it("the LINEAGE claim posts under `answering_artifact_id`", async () => {
    const r = mount();
    await send(r, QUERY, { capability_id: "C4" }, undefined, undefined, "ask-1");
    expect(transport.request!.answering_artifact_id).toBe("ask-1");
  });

  it("ABSENT, NOT EMPTY — an ordinary turn carries none of the four keys", async () => {
    // THE DISTINCTION THE FUNCTIONS EXIST FOR, asserted at last on the body. `{bound_slots: {}}`
    // is a CLAIM that a menu was answered, against a server that branches on the field being
    // None and validates whatever it finds against a recomputed menu.
    const r = mount();
    await startTurn(r);
    for (const key of ["bound_slots", "spoken_slot", "spoken_answer", "answering_artifact_id"]) {
      expect(transport.request, key).not.toHaveProperty(key);
    }
    // The control: the turn really did post.
    expect(transport.request!.message).toBe(QUERY);
  });

  it("an EMPTY pick is omitted rather than posted as `{}`", async () => {
    const r = mount();
    await send(r, QUERY, {});
    expect(transport.request).not.toHaveProperty("bound_slots");
  });

  it("a HALF-POPULATED spoken answer posts neither half", async () => {
    // An answer with no slot has nowhere to land; a slot with no answer claims someone replied
    // with nothing. Both or neither, decided in one place.
    const r = mount();
    await send(r, QUERY, undefined, { slot: "capability_id", answer: "   " });
    expect(transport.request).not.toHaveProperty("spoken_answer");
    expect(transport.request).not.toHaveProperty("spoken_slot");
  });

  it("the DISPLAY LABEL never reaches the wire", async () => {
    // `answeredWith` is what a person looked at. The body carries ids and words; a display
    // string riding along would be a field the server never asked for and cannot validate.
    const r = mount();
    await send(
      r, QUERY, { capability_id: "C4" }, undefined,
      { slot: "capability_id", label: "Inventory Visibility", value: "C4" }, "ask-1",
    );
    expect(JSON.stringify(transport.request)).not.toContain("Inventory Visibility");
    expect(transport.request!.bound_slots).toEqual({ capability_id: "C4" });
  });
});

/**
 * ── WHAT A COMPOSER TURN POSTS, WHICH UNTIL NOW WAS NO LINEAGE AT ALL ──────────────────────
 *
 * The block above covers the ask-card paths, which pass the claim explicitly. `InputBar` calls
 * `sendMessage(value.trim())` with four arguments missing, and that is the surface a free-text
 * question goes through — a safety follow-up, and `draft a risk assessment for HAZ-1003`. Every
 * such turn entered the graph parentless.
 *
 * These seals are on the BODY rather than on the predicate, because the predicate cannot be
 * wrong in the way that matters here: the hazard is WHEN the drawn card is read, not which card
 * qualifies.
 */
describe("what a composer turn posts — the defaulted lineage claim", () => {
  const drawn = (o: Partial<Artifact> = {}): Artifact => ({
    id: "prev-answer",
    created_at: 1_000,
    updated_at: 1_000,
    valid_as_of: 1_000,
    valid_until: null,
    question_text: "what is the burn rate?",
    summary: "",
    resolved_intent: {},
    message_id: "msg-prev",
    status: "complete",
    rendered_output: null,
    produced_by: { actor_type: "agent", actor_id: "engine_a" },
    produced_for: { user_id: "bob", is_authenticated: true, entitlement_source: "none" },
    routing: null,
    sources: [],
    graph_trace: [],
    graph_trace_alternates: [],
    derived_from_artifact_id: null,
    durability_status: "durable",
    watermark: 1,
    ...o,
  });

  /** Put a card on the canvas and foreground it, exactly as a finished turn leaves things. */
  const foreground = (a: Artifact) => {
    useCanvasStore.setState({ artifacts: [a], currentArtifactId: a.id });
  };

  const composerTurn = async (r: ReturnType<typeof mount>) => {
    // FOUR ARGUMENTS SHORT, like InputBar. If this grew a fifth argument the seal would be
    // testing the ask-card path instead and would pass for the wrong reason.
    await act(async () => {
      r.result.current.sendMessage(QUERY);
      await flush();
    });
  };

  it("claims the drawn answer as the parent, with no argument from the caller", async () => {
    foreground(drawn());
    const r = mount();
    await composerTurn(r);
    expect(transport.request!.answering_artifact_id).toBe("prev-answer");
  });

  it("⛔ AND THE SERVER'S ANSWER TURNS ON THE GRAPH — the arm above seals a field that is now kept", async () => {
    /*
      THE OUTCOME, BESIDE THE SEND, MEASURED ON THE BODY THE HOOK REALLY POSTS.

      Every other arm in this describe asserts WHICH id is claimed. None asked whether the claim
      survives. When this arm was written `gateway.py` honoured it only when the same turn carried a
      pick or typed words:

          _answers_something = bool(request.bound_slots) or bool(request.spoken_answer)

      A composer turn carries neither, by design, so the id sealed one arm above was nulled before
      the route reuse, the inherited chain slots and `derived_from_artifact_id` ever read it. The
      verdict is asserted here rather than in `lineageHonoured.test.ts` alone because that file
      reassembles a body from the three spread functions; this one has the real request in hand,
      so it cannot agree with me about what a composer turn posts.

      WHY IT ASSERTED THE REFUSAL RATHER THAN THE FIX: satisfying that guard meant posting
      `spoken_answer`, which the gateway pairs with `spoken_slot`, and a composer turn has no slot
      name to give it. Inventing one would feed the resolution ladder a slot nobody resolved —
      trading a missing lineage arrow for a wrong route. So the question went to the architect, and
      this arm said it "goes RED the day it is ruled either way, which is the only honest way to
      hold someone else's decision."

      ⛔ IT WAS RULED, AND THIS ARM DID NOT GO RED. THAT IS THE MORE IMPORTANT FINDING.

      `invincible-agent` d3944da8 (2026-09-27) widened the rule: prose naming an ask IS honoured,
      provided the graph vouches that the ask is this caller's, while the pre-resolved route keeps
      the narrow predicate. This arm asserted `lineageClaimVerdict(body) === "refused"` — and
      `lineageClaimVerdict` is cortex's own COPY of the producer's rule. So on the day the producer
      moved, the arm compared the mirror against itself and passed. A tripwire pinned to a mirror
      cannot report that the mirror is stale; what reddened were the arms in
      `lineageHonoured.test.ts` that read the producer's source live.

      The lesson is kept where it was learned rather than only in the report: an arm that means to
      hold someone else's decision has to read THEIR artifact. This one reads the hook's real
      request, which is its job and is why it stays — but the verdict half of it is now a mirror
      check, and the live seal is what holds the producer.
    */
    foreground(drawn());
    const r = mount();
    await composerTurn(r);
    const body = transport.request as unknown as LineageBearingBody;
    expect(body.answering_artifact_id).toBe("prev-answer"); // the claim really is posted
    expect(transport.request).not.toHaveProperty("bound_slots");
    expect(transport.request).not.toHaveProperty("spoken_answer");
    // `ownership_decides`, not `honoured`: the widened arm pays for itself with a graph read that
    // only the server can do. For a card cortex drew this turn that read should pass — but "should"
    // is not something a client can assert, and cortex's own ordering seal below (the pending row
    // landing after the drawn card is read) is exactly the window where it might not.
    expect(lineageClaimVerdict(body)).toBe("ownership_decides");
  });

  it("an ASKABLE PICK posts askable_pick under the SAME cell, with no lineage claim and no seed_panel", async () => {
    // A drawn answer is foregrounded, so a composer turn WOULD claim it (arm above). A pick must not:
    // the server refuses askable_pick beside answering_artifact_id or seed_panel.
    foreground(drawn());
    usePersonaStore.setState({
      entitlements: { user_id: "u", source: "topaz", default: null, cells: [{ persona: "P1", domain: "D1" }] },
      selectedPersona: "P1",
      selectedDomains: ["D1"],
    } as never);
    const r = mount();
    let out: unknown;
    await act(async () => {
      out = r.result.current.sendAsk("Row name", { verb: "the.verb", bindings: {} });
      await flush();
    });
    expect(out).toBe(true);
    const req = transport.request!;
    expect(req.message).toBe("Row name");
    expect(req.askable_pick).toEqual({ verb: "the.verb", bindings: {} });
    expect(req.active_persona).toBe("P1");
    expect(req.active_domains).toEqual(["D1"]);
    expect(req).not.toHaveProperty("seed_panel");
    expect(req).not.toHaveProperty("answering_artifact_id");
    expect(req).not.toHaveProperty("bound_slots");
  });

  it("a pick refused with 422 shows the SERVED words as the message error, not the generic text", async () => {
    // The stream throws the Response itself from onopen and onerror rethrows it (client.ts).
    const words = "askable_pick_verb_not_visible: the verb is not visible in this cell";
    const r = mount();
    await act(async () => {
      r.result.current.sendAsk("Row", { verb: "v", bindings: {} });
      await flush();
    });
    await act(async () => {
      transport.settle!.reject(new Response(JSON.stringify({ detail: words }), { status: 422, headers: { "content-type": "application/json" } }));
      await flush();
    });
    await waitFor(() => expect(agentMsg().error).toBe(words));
    expect(agentMsg().error).not.toBe("NETWORK_OR_BACKEND_UNREACHABLE");
  });

  it("a pick that is answered 401 shows the sign-in sentence, not 'the server refused this (401)' (2026-11-26)", async () => {
    const r = mount();
    await act(async () => {
      r.result.current.sendAsk("Row", { verb: "v", bindings: {} });
      await flush();
    });
    await act(async () => {
      transport.settle!.reject(new Response(JSON.stringify({ detail: "Not authenticated" }), { status: 401 }));
      await flush();
    });
    await waitFor(() => expect(agentMsg().error).toBe("Your sign-in expired — signing you in again."));
  });

  it("an ordinary question refused the same way keeps the generic unreachable text", async () => {
    const r = mount();
    await startTurn(r);
    await act(async () => {
      transport.settle!.reject(new Response(JSON.stringify({ detail: "served words" }), { status: 422 }));
      await flush();
    });
    await waitFor(() => expect(agentMsg().error).toBe("NETWORK_OR_BACKEND_UNREACHABLE"));
  });

  for (const [cause, kind] of [
    ["askable_pick_unroutable", "understanding"],
    ["askable_pick_fell_back", "verifying_route"],
  ] as const) {
    it(`a pick that ends in ${cause} is drawn as a FAILURE, never a normal answer`, async () => {
      // Shape from gateway.py (f7c3f5e6) _perror(): message, kind, retryable, cause; then stream_end.
      const message = "the picked measure's route is no longer valid: x";
      const r = mount();
      await act(async () => {
        r.result.current.sendAsk("Row", { verb: "v", bindings: {} });
        await flush();
      });
      emit({ type: "pipeline_error", kind, message, retryable: kind === "verifying_route", cause } as StreamEvent);
      emit({ type: "stream_end" } as StreamEvent);
      const row = steps().find((s) => s.kind === kind)!;
      expect(row.status).toBe("error");
      expect(row.label).toBe(message);
      expect(agentMsg().isReceipt).toBeFalsy();
      expect(agentMsg().content ?? "").not.toMatch(/deployed to Canvas/);
      expect(artifact().status).not.toBe("complete");
    });
  }

  it("an ordinary composer turn carries no askable_pick", async () => {
    const r = mount();
    await composerTurn(r);
    expect(transport.request).not.toHaveProperty("askable_pick");
  });

  it("sendAsk is refused, like any send, while the entitlements are loading", async () => {
    usePersonaStore.setState({ entitlements: null, entitlementsError: null, entitlementsLoading: true } as never);
    const r = mount();
    let out: unknown;
    await act(async () => {
      out = r.result.current.sendAsk("Row", { verb: "v", bindings: {} });
      await flush();
    });
    expect(out).toEqual({ notSent: expect.stringMatching(/still loading/) });
    expect(transport.calls).toBe(0);
  });

  it("an answered ask IS honoured, so the refusal above is about the composer and not the field", async () => {
    // The contrasting half. Without it "refused" reads as the field never working anywhere, and
    // the two ask-card paths — which is where every menu answer goes — are honoured today.
    foreground(drawn());
    const r = mount();
    await act(async () => {
      r.result.current.sendMessage(QUERY, { capability_id: "C4" }, undefined, undefined, "ask-1");
      await flush();
    });
    expect(lineageClaimVerdict(transport.request as unknown as LineageBearingBody)).toBe("honoured");
  });

  it("⛔ NEVER THE TURN'S OWN ARTIFACT — the drawn card is read before the pending row lands", async () => {
    // THE ORDERING SEAL, and the one bug this whole change could plausibly have shipped.
    // `createPendingArtifact` foregrounds the new row a few dozen lines after the read; taken
    // afterwards, the claim equals `artifact_id` and the turn is its own parent — which MERGE
    // accepts silently. Asserted as a relationship rather than a literal so it survives the id
    // being generated.
    foreground(drawn());
    const r = mount();
    await composerTurn(r);
    expect(transport.request!.answering_artifact_id).not.toBe(transport.request!.artifact_id);
    // The control: both fields really are present, so `not.toBe` is not comparing two undefineds.
    expect(transport.request!.artifact_id).toBeTruthy();
    expect(transport.request!.answering_artifact_id).toBeTruthy();
  });

  it("AN EXPLICIT CLAIM WINS — the ask card's id is not overridden by whatever is drawn", async () => {
    // The ask card names the artifact its question was asked ON, deliberately not the drawn one.
    // A default that won here would silently re-point every answered ask.
    foreground(drawn());
    const r = mount();
    await act(async () => {
      r.result.current.sendMessage(QUERY, { capability_id: "C4" }, undefined, undefined, "ask-1");
      await flush();
    });
    expect(transport.request!.answering_artifact_id).toBe("ask-1");
  });

  it("a drawn TASK card claims nothing — a task id names no AnswerArtifact", async () => {
    foreground(drawn({ id: "task:row-9" }));
    const r = mount();
    await composerTurn(r);
    expect(transport.request).not.toHaveProperty("answering_artifact_id");
    expect(transport.request!.message).toBe(QUERY);
  });

  it("a drawn card that never reached the substrate claims nothing", async () => {
    // Read on screen, absent from the graph of record. The honest state the type keeps separate
    // from `status` for exactly this kind of decision.
    foreground(drawn({ status: "complete", durability_status: "persistence_failed" }));
    const r = mount();
    await composerTurn(r);
    expect(transport.request).not.toHaveProperty("answering_artifact_id");
  });

  it("a drawn ASK claims nothing, so typing past a question does not fold it", async () => {
    foreground(
      drawn({
        rendered_output: {
          components: [{ archetype: "ELICITATION" }],
        } as Artifact["rendered_output"],
      }),
    );
    const r = mount();
    await composerTurn(r);
    expect(transport.request).not.toHaveProperty("answering_artifact_id");
  });
});

describe("the send gate — no question until the entitlement list has loaded (ruling 2026-11-16)", () => {
  const send = async (r: ReturnType<typeof mount>) => {
    let out: unknown;
    await act(async () => {
      out = r.result.current.sendMessage(QUERY);
      await flush();
    });
    return out;
  };

  it("LOADING: refused with a reason, no transport call, no message added", async () => {
    usePersonaStore.setState({ entitlements: null, entitlementsError: null, entitlementsLoading: true } as never);
    const r = mount();
    const out = await send(r);
    expect(out).toEqual({ notSent: expect.stringMatching(/still loading/) });
    expect(transport.calls).toBe(0);
    expect(messages()).toHaveLength(0);
    expect(artifacts()).toHaveLength(0);
  });

  it("FAILED: refused, and the reason carries the error", async () => {
    usePersonaStore.setState({ entitlements: null, entitlementsError: "HTTP 503 upstream", entitlementsLoading: false } as never);
    const r = mount();
    const out = (await send(r)) as { notSent: string };
    expect(out.notSent).toContain("HTTP 503 upstream");
    expect(out.notSent).toMatch(/nothing was sent/);
    expect(transport.calls).toBe(0);
    expect(messages()).toHaveLength(0);
  });

  it("READY: goes, and the body carries exactly the readiness cell", async () => {
    usePersonaStore.setState({
      entitlements: {
        user_id: "u", source: "topaz", default: null,
        cells: [
          { persona: "PROGRAM_FINANCE_ANALYST", domain: "PROGRAM_FINANCE" },
          { persona: "PROGRAM_FINANCE_ANALYST", domain: "DOCS" },
        ],
      },
      selectedPersona: "PROGRAM_FINANCE_ANALYST",
      selectedDomains: ["PROGRAM_FINANCE"],
    } as never);
    const r = mount();
    const out = await send(r);
    expect(out).toBe(true);
    expect(transport.calls).toBe(1);
    const expected = sendReadiness(usePersonaStore.getState());
    expect(expected.ready && expected.cell).toBeTruthy();
    expect(transport.request!.active_persona).toBe("PROGRAM_FINANCE_ANALYST");
    expect(transport.request!.active_domains).toEqual(["PROGRAM_FINANCE", "DOCS"]);
  });

  it("MOCK GROUNDING while loading is not refused: the mock still runs", async () => {
    usePersonaStore.setState({ entitlements: null, entitlementsError: null, entitlementsLoading: true } as never);
    window.localStorage.setItem(MOCK_KEY, "1");
    try {
      const r = mount();
      const out = await send(r);
      expect(out).toBe(true);
      expect(transport.calls).toBe(0);
      expect(messages().some((m) => m.role === "user")).toBe(true);
    } finally {
      window.localStorage.removeItem(MOCK_KEY);
    }
  });
});

describe("useInterviewAgent — a stage is called by its own name, never another stage's", () => {
  // The handler used to fall through to "Composing the answer" for any kind it did not know, so the
  // first stage of a path cortex had not heard of claimed to be the LAST stage. Architect,
  // 2026-11-27: an unknown stage shows its own name, or a neutral "Working".
  const labelOf = (kind: string) => steps().find((s) => s.kind === kind)?.label;

  it("`waiting` (lane 74) reads \"Waiting to start\"", async () => {
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "waiting" as never, status: "started" });
    expect(labelOf("waiting")).toBe("Waiting to start");
  });

  it("an unknown kind shows its own name, and no known stage's label", async () => {
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "route_confirm" as never, status: "started" });
    expect(labelOf("route_confirm")).toBe("Route confirm");
    expect(labelOf("route_confirm")).not.toBe("Composing the answer");
  });

  it("the canonical five keep their labels", async () => {
    const r = mount();
    await startTurn(r);
    emit({ type: "pipeline_stage", kind: "composing", status: "started" });
    emit({ type: "pipeline_stage", kind: "locating", status: "started" });
    expect(labelOf("composing")).toBe("Composing the answer");
    expect(labelOf("locating")).toBe("Locating the subject");
  });
});

describe("useInterviewAgent — livePhases live rows", () => {
  const live = (): StreamEvent[] => [
    { type: "pipeline_stage", kind: "locating", status: "started" },
    { type: "pipeline_stage", kind: "choosing_action", status: "started" },
    {
      type: "route_decision",
      decision: {
        about: { label: "Widget Alpha", uri: "urn:x:Widget", confidence: 0.9 },
        action: { label: "assess", iri: "mesh:assess", confidence: 0.8, classify_called: true, candidate_count: 1 },
        handled_by: { engine_name: "E", provider: "p", endpoint_url: "u" },
      },
    } as StreamEvent,
  ];

  it("flag off: no message ever gets liveRead", async () => {
    const r = mount();
    await startTurn(r);
    for (const e of live()) {
      emit(e);
      expect(messages().every((m) => m.liveRead === undefined)).toBe(true);
    }
  });

  it("flag on: started then route_decision yields subject and action finished", async () => {
    window.localStorage.setItem("cortex.livePhases", "1");
    try {
      const r = mount();
      await startTurn(r);
      const [a, b, c] = live();
      emit(a);
      expect(agentMsg().liveRead).toEqual({ subject: { state: "started" } });
      emit(b);
      emit(c);
      expect(agentMsg().liveRead).toEqual({
        subject: { state: "finished", label: "Widget Alpha", confidence: 0.9 },
        action: { state: "finished", label: "assess", confidence: 0.8 },
      });
    } finally {
      window.localStorage.removeItem("cortex.livePhases");
    }
  });
});

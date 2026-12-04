/**
 * A FAILED ARTIFACT RENDERED IDENTICALLY TO AN EMPTY SUCCESSFUL ONE.
 *
 * A finance brief came back `status: failed`, `rendered_output` 0 bytes, with an `excluded[]`
 * naming the gate that removed the verb. The canvas tile drew the summary line and nothing
 * else — the same as a successful answer that produced no components, and the same as one still
 * in flight. **`status` was in the row the whole time and that surface did not read it.**
 *
 * It cost two hours and three reads of the artifact store to establish what the row already
 * said.
 *
 * ── AND THE TRACE WAS BEING DROPPED BY ITS OWN READER ─────────────────────────────────────
 *
 * `readExclusions` required a `verb` field and discarded any row without one. The producer
 * emits `uri` — measured at `direct_dispatch.py:510` in the serving pod — so EVERY ARITY
 * EXCLUSION WAS SILENTLY DISCARDED. The contract above that function says *a silent removal is
 * indistinguishable from "there was never an answer"*, and the reader written to prevent that
 * was removing them silently, over a field name.
 *
 * ── WHAT THESE SEALS CANNOT DISTINGUISH ───────────────────────────────────────────────────
 *
 * They cannot tell a gate that recorded no reason from one whose reason was lost in transit —
 * both arrive as an empty string and both render the gate alone. And they assert what the card
 * SAYS, never that the attempt truly failed: `status` is the producer's claim and this surface
 * reports it rather than checking it.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { AttemptFailed } from "./AttemptFailed";
import {
  flagStanding,
  readExclusions,
  readExclusionSplit,
  readEngineFailure,
  readFailureCause,
} from "@/lib/routing";
import type { Artifact } from "@/api/types";
import { useInterviewStore } from "@/store/useInterviewStore";

afterEach(cleanup);

/** The shape the producer actually sends — `uri`, not `verb`. */
const LIVE_EXCLUSION = {
  uri: "mesh:finProgramBrief",
  gate: "arity",
  reason: "verb requires an instance; none was bound",
};

const artifact = (over: Record<string, unknown> = {}): Artifact =>
  ({
    id: "artifact-2-1789404372153",
    status: "failed",
    rendered_output: null,
    routing: { excluded: [LIVE_EXCLUSION] },
    ...over,
  }) as unknown as Artifact;

describe("the exclusion trace survives its own reader", () => {
  it("reads the producer's `uri`, which it was discarding", () => {
    // The defect, at the reader. Before this, every arity exclusion vanished here and the
    // decision path showed nothing removed.
    const rows = readExclusions([LIVE_EXCLUSION]);
    expect(rows).toHaveLength(1);
    expect(rows[0].verb).toBe("mesh:finProgramBrief");
    expect(rows[0].gate).toBe("arity");
  });

  it("still reads `verb`, and prefers it when both are present", () => {
    // The declared name stays primary — the control that stops this becoming a rename.
    expect(readExclusions([{ verb: "a:X", gate: "domain" }])[0].verb).toBe("a:X");
    expect(readExclusions([{ verb: "a:X", uri: "a:Y", gate: "domain" }])[0].verb).toBe("a:X");
  });

  it("still drops a row that names no verb under EITHER key", () => {
    // Widening the reader must not make it credulous: a row naming nothing cannot be reported.
    expect(readExclusions([{ gate: "arity", reason: "x" }])).toEqual([]);
    expect(readExclusions([{ uri: "   ", gate: "arity" }])).toEqual([]);
  });
});

describe("a failed attempt says so, and names the gate", () => {
  it("renders the failure and the exclusion", () => {
    render(<AttemptFailed artifact={artifact()} />);
    const note = document.querySelector("[data-attempt-failed]")!;
    expect(note).not.toBeNull();
    expect(note.textContent).toMatch(/this attempt failed/i);
    expect(note.textContent).toContain("finProgramBrief");
    expect(note.textContent).toContain("arity");
  });

  it("prints the gate's own words and invents none", () => {
    // `ExcludedCandidate`'s contract: the three fields are the producer's, read verbatim. This
    // surface has no vocabulary of gates and must not acquire one, or the next gate anyone adds
    // renders as an unknown token instead of inheriting the trace.
    render(<AttemptFailed artifact={artifact()} />);
    const note = document.querySelector("[data-attempt-failed]")!;
    expect(note.textContent).toContain("verb requires an instance; none was bound");
  });

  it("renders NOTHING for an artifact that did not fail — the control", () => {
    // Without this, a component that always drew the failure would pass everything above and
    // mark every answer on the board as failed.
    for (const status of ["complete", "pending"]) {
      const { unmount } = render(<AttemptFailed artifact={artifact({ status })} />);
      expect(document.querySelector("[data-attempt-failed]"), status).toBeNull();
      unmount();
    }
  });

  it("says a failure had NO TRACE rather than showing an empty list", () => {
    // Failed-and-unexplained is a different fact from failed-and-explained, and saying which
    // stops a reader hunting for a reason that was never recorded.
    render(<AttemptFailed artifact={artifact({ routing: { excluded: [] } })} />);
    expect(document.querySelector("[data-failure-untraced]")).not.toBeNull();
    expect(document.querySelector("[data-failure-exclusions]")).toBeNull();
  });

  it("says the same when routing is absent entirely", () => {
    render(<AttemptFailed artifact={artifact({ routing: null })} />);
    expect(document.querySelector("[data-attempt-failed]")).not.toBeNull();
    expect(document.querySelector("[data-failure-untraced]")).not.toBeNull();
  });

  it("names a gate that gave no reason, without inventing one", () => {
    render(
      <AttemptFailed
        artifact={artifact({ routing: { excluded: [{ uri: "a:X", gate: "permission" }] } })}
      />,
    );
    const note = document.querySelector("[data-attempt-failed]")!;
    expect(note.textContent).toContain("permission");
    expect(note.textContent).toContain("X");
  });

  it("folds an IRI to its local name the way the registry does", () => {
    render(
      <AttemptFailed
        artifact={artifact({
          routing: { excluded: [{ uri: "http://invincible-agent/mesh#finProgramBrief", gate: "arity" }] },
        })}
      />,
    );
    expect(document.querySelector("[data-attempt-failed]")!.textContent).toContain(
      "finProgramBrief",
    );
  });
});

describe("it is mounted on BOTH surfaces", () => {
  // A failure visible on one surface and blank on the other is the shape that makes a defect
  // look intermittent — and is exactly how this one survived: the full pane said "This attempt
  // failed." while the canvas tile, which is where a reader actually lands, said nothing.
  const src = (f: string) =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("node:fs") as typeof import("node:fs")).readFileSync(
      (require("node:path") as typeof import("node:path")).join(__dirname, f),
      "utf8",
    );

  it("the canvas tile mounts it", () => {
    expect(src("StageCard.tsx")).toContain("<AttemptFailed");
  });

  it("the full pane mounts it", () => {
    expect(src("CanvasPane.tsx")).toContain("<AttemptFailed");
  });
});

/**
 * FLAGGED IS NOT REMOVED — the same key, opposite decisions.
 *
 * The arity gate STOPPED EXCLUDING on 2026-09-04: removing the only verb that fits abstains for
 * the reason it would have asked about, so it keeps the verb and marks it. Measured at
 * `direct_dispatch.py:507` in the serving pod (`cd924db`):
 *
 *     {"uri": ..., "gate": "arity", "reason": "needs_instance", "disposal": "flagged"}
 *
 * So a LIVE candidate rendered as "excluded by arity" — under a key whose name says deleted,
 * with a label asserting the reverse of the decision taken. And the reverse is the ACTIONABLE
 * half: a flagged verb tells the reader to supply the instance, while "excluded" tells them the
 * verb is gone and there is nothing to supply.
 *
 * ── MY OWN FIXTURE WAS THE PARAPHRASE, NOT THE WIRE ───────────────────────────────────────
 *
 * The exclusion fixture in this file carried no `disposal` at all, because I built it from a
 * description in a message rather than from the producer. It passed — as a REMOVAL — which is
 * exactly the mislabel being fixed. A fixture written from an account of the payload agrees
 * with the account, not with the payload.
 */
describe("a flagged candidate is not reported as removed", () => {
  /** The producer's real arity row. */
  const FLAGGED = {
    uri: "mesh:finProgramBrief",
    gate: "arity",
    reason: "needs_instance",
    disposal: "flagged",
  };
  /** A genuine removal, for the other half of the partition. */
  const REMOVED = {
    uri: "mesh:someOtherVerb",
    gate: "domain",
    reason: "out of scope",
    disposal: "removed",
  };

  it("partitions the two, and neither half is the other's leftovers", () => {
    const { removed, flagged } = readExclusionSplit([FLAGGED, REMOVED], undefined);
    expect(flagged.map((r) => r.verb)).toEqual(["mesh:finProgramBrief"]);
    expect(removed.map((r) => r.verb)).toEqual(["mesh:someOtherVerb"]);
  });

  it("treats an ABSENT disposal as removed — mislabel is visible, absence is not", () => {
    // Every row predating the field meant "removed", which is what the key name says. It can
    // mislabel an older flagged row; a disappearance could not be seen at all.
    const { removed, flagged } = readExclusionSplit([{ uri: "a:X", gate: "arity" }], undefined);
    expect(removed).toHaveLength(1);
    expect(flagged).toHaveLength(0);
  });

  it("does NOT absorb an unrecognised disposal into flagged", () => {
    // The partition's whole point. A `flagged` computed as "everything not removed" would take
    // any third disposal the gate ever adds and render it as a live candidate — a claim about a
    // decision, made from not recognising a word.
    const { removed, flagged } = readExclusionSplit(
      [{ uri: "a:X", gate: "arity", disposal: "deferred" }],
      undefined,
    );
    expect(flagged).toHaveLength(0);
    expect(removed).toHaveLength(1);
  });

  it("reads the producer's newer `flags` key as flagged regardless of the row's own field", () => {
    // A row arriving under that key is one the gate kept; the key is the claim.
    const { removed, flagged } = readExclusionSplit(undefined, [{ uri: "a:X", gate: "arity" }]);
    expect(flagged).toHaveLength(1);
    expect(removed).toHaveLength(0);
  });

  it("DE-DUPLICATES across the additive window, where both keys carry the same row", () => {
    // The producer added `flags` without narrowing `excluded`, on purpose, so this reader is
    // not the second place an arity row vanishes. Reading both naively lists every flagged
    // candidate twice, and the fix would look like a new defect.
    const { removed, flagged } = readExclusionSplit([FLAGGED], [FLAGGED]);
    expect(flagged).toHaveLength(1);
    expect(removed).toHaveLength(0);
  });

  it("the CARD says kept-and-flagged, never excluded", () => {
    render(<AttemptFailed artifact={artifact({ routing: { excluded: [FLAGGED] } })} />);
    const flags = document.querySelector("[data-failure-flags]")!;
    expect(flags).not.toBeNull();
    expect(flags.textContent).toContain("finProgramBrief");
    expect(flags.textContent).toMatch(/asked rather than excluded/i);
    // And it must not also appear as a removal.
    expect(document.querySelector("[data-failure-exclusions]")).toBeNull();
  });

  it("a failure explained ONLY by flags is explained — not 'no trace'", () => {
    // `data-failure-untraced` means nothing was recorded. A flagged candidate IS the record.
    render(<AttemptFailed artifact={artifact({ routing: { excluded: [FLAGGED] } })} />);
    expect(document.querySelector("[data-failure-untraced]")).toBeNull();
  });

  it("still reports a genuine removal as removed — the control", () => {
    // Without this, a card that rendered everything as a flag would pass every assertion above
    // while telling a reader that a domain-excluded verb is waiting for an instance.
    render(<AttemptFailed artifact={artifact({ routing: { excluded: [REMOVED] } })} />);
    expect(document.querySelector("[data-failure-exclusions]")).not.toBeNull();
    expect(document.querySelector("[data-failure-flags]")).toBeNull();
  });
});

/**
 * THE JOIN BETWEEN TWO DECLARATIONS OF ONE FACT — a regression guard, NOT a population split.
 *
 * ⛔ THESE TESTS CANNOT TELL YOU THE WORLD PRODUCES A CONTRADICTED ROW. They prove the renderer
 * behaves correctly when handed one, and the fixture is the thing handing it over. That is the
 * gap between a guard being RIGHT and a guard being REACHABLE, and only the first is sealed
 * here.
 *
 * It is unreachable today. `instance_resolved` is `bool(subject_instance_id)` (gateway.py:3340,
 * :3399) and the gate flags on `not subject_instance_id` (dynamic_supervisor.py:956), off one
 * variable assigned once at direct_dispatch.py:198 and never reassigned before either read. So
 * ZERO CONTRADICTED MEANS NOTHING ABOUT DEFECTS — do not let a clean panel be read as evidence.
 *
 * AND THE DEFECT THIS WAS BUILT FOR WOULD NOT TRIP IT: on NP-MERIDIAN both halves said "no
 * instance" and both were wrong, the bound value being in the chain's slots where neither
 * looked. Self-consistent and false is precisely the case a consistency check cannot see.
 *
 * It ships as the guard on the JOIN: two declarations of one fact, rendered on separate surfaces
 * since June, each happy alone. If someone ever makes the gate read a different field than the
 * projection reports, this is the only thing watching.
 */
describe("the two declarations of the instance fact are joined, not merely rendered", () => {
  const FLAG = {
    uri: "mesh:finProgramBrief",
    gate: "arity",
    reason: "needs_instance",
    disposal: "flagged",
  };
  const withInstance = (instance_resolved?: boolean) =>
    artifact({
      routing: {
        excluded: [FLAG],
        about: instance_resolved === undefined ? {} : { instance_resolved },
      },
    });

  it("calls it CONTRADICTED when an instance resolved on the same turn", () => {
    render(<AttemptFailed artifact={withInstance(true)} />);
    const row = document.querySelector("[data-flag-standing]")!;
    expect(row).not.toBeNull();
    expect(row.getAttribute("data-flag-standing")).toBe("contradicted");
    expect(row.textContent).toMatch(/contradicts the record/i);
  });

  it("calls it CONSISTENT when no instance resolved — THE CONTROL", () => {
    // Without this, a surface that stamped "contradicted" on every flag would pass the test
    // above and report the whole pre-fix population as defects. This is the assertion that
    // makes the one above mean something.
    render(<AttemptFailed artifact={withInstance(false)} />);
    const row = document.querySelector("[data-flag-standing]")!;
    expect(row.getAttribute("data-flag-standing")).toBe("consistent");
    expect(row.textContent).not.toMatch(/contradicts the record/i);
  });

  it("treats an ABSENT instance_resolved as no contradiction, not as a false", () => {
    // A record that never carried the fact cannot deny anything with it. Voting absence into
    // either pile is a claim made from a field that was never sent.
    render(<AttemptFailed artifact={withInstance(undefined)} />);
    expect(document.querySelector("[data-flag-standing]")!.getAttribute("data-flag-standing")).toBe(
      "consistent",
    );
  });

  it("claims nothing from a gate it does not recognise", () => {
    // Announcing a defect from not recognising a word is the error the partition above exists
    // to avoid; here it would send someone hunting a bug that is not there.
    expect(flagStanding({ verb: "a:X", gate: "budget", reason: "over cap" }, true)).toBe(
      "consistent",
    );
  });

  it("reads the producer's reason as well as the gate name", () => {
    // The gate label is the weaker signal — a renamed gate must not silently stop the check.
    expect(flagStanding({ verb: "a:X", gate: "", reason: "needs_instance" }, true)).toBe(
      "contradicted",
    );
    expect(flagStanding({ verb: "a:X", gate: "ARITY", reason: "" }, true)).toBe("contradicted");
  });

  it("the OTHER surface carries the same discriminator", () => {
    // A defect visible on the canvas card and blank in the HUD is the intermittent shape this
    // file already paid for once.
    const src = (require("node:fs") as typeof import("node:fs")).readFileSync(
      (require("node:path") as typeof import("node:path")).join(
        __dirname,
        "..",
        "HUD",
        "DecisionPathDiagram.tsx",
      ),
      "utf8",
    );
    expect(src).toContain("flagStanding");
    expect(src).toContain("data-flag-standing");
  });
});

/**
 * THE CARD LED WITH THE WRONG FACT.
 *
 * It opened with the exclusion list, and exclusions are routing WORKING — `no_verb_in_scope`
 * means the domain gate did its job. A reader landing on that goes off to audit a gate that
 * behaved correctly, while the supervisor's own account of the failure sat one field away:
 * rendered LAST, dimmed to `text-slate-500`, and dropped entirely when `compact` — which is the
 * canvas tile, the surface people actually land on. The most important fact was hidden exactly
 * where it was most needed, and the variant that hid it had no other effect, so it is gone.
 *
 * `route_status` and `fallback_reason` are kept SEPARATE and printed VERBATIM: `infra_error`
 * (routing could not run) and `no_match` (it ran and landed nowhere) have opposite repairs, and
 * any paraphrase collapses them.
 */
describe("the card leads with the dispatch's own failure", () => {
  const failed = (routing: Record<string, unknown> | null) =>
    artifact({ routing }) ;

  it("renders the supervisor's status and reason, verbatim", () => {
    render(<AttemptFailed artifact={failed({ route_status: "infra_error", fallback_reason: "subject_unknown" })} />);
    const el = document.querySelector("[data-failure-cause]")!;
    expect(el).not.toBeNull();
    expect(el.textContent).toContain("infra_error");
    expect(el.textContent).toContain("subject_unknown");
    expect(el.getAttribute("data-route-status")).toBe("infra_error");
  });

  it("puts the cause BEFORE the candidates in the DOM — the actual requirement", () => {
    // "Leads with" is an ORDER claim, and a test that only asserts both are present passes a
    // card that still buries the cause underneath the exclusion list.
    render(
      <AttemptFailed
        artifact={failed({
          route_status: "no_match",
          fallback_reason: "no_compatible_verbs",
          excluded: [{ uri: "a:X", gate: "domain", reason: "no_verb_in_scope" }],
        })}
      />,
    );
    const cause = document.querySelector("[data-failure-cause]")!;
    const list = document.querySelector("[data-failure-exclusions]")!;
    expect(cause).not.toBeNull();
    expect(list).not.toBeNull();
    // Node.DOCUMENT_POSITION_FOLLOWING === 4: the list follows the cause.
    expect(cause.compareDocumentPosition(list) & 4).toBeTruthy();
  });

  it("distinguishes infra_error from no_match rather than collapsing them", () => {
    // Opposite repairs: fix the substrate, or fix the question. One label for both is the
    // "unreachable" mistake this repo has already paid for once on the version row.
    for (const status of ["infra_error", "no_match"]) {
      const { unmount } = render(<AttemptFailed artifact={failed({ route_status: status })} />);
      expect(document.querySelector("[data-failure-cause]")!.textContent, status).toContain(status);
      unmount();
    }
  });

  it("a failure explained ONLY by a cause is EXPLAINED — not 'no trace'", () => {
    // The same defect the flags fix had to correct: `untraced` keyed on the exclusion list
    // alone, so a failure the supervisor DID explain reported as unexplained, sending a reader
    // to hunt for a reason that is on the card.
    render(<AttemptFailed artifact={failed({ route_status: "infra_error" })} />);
    expect(document.querySelector("[data-failure-untraced]")).toBeNull();
  });

  it("still says NO TRACE when nothing at all was recorded — the control", () => {
    // Without this, a card that never showed the untraced note would pass everything above
    // while silently dropping the failed-and-unexplained case.
    render(<AttemptFailed artifact={failed(null)} />);
    expect(document.querySelector("[data-failure-untraced]")).not.toBeNull();
    expect(document.querySelector("[data-failure-cause]")).toBeNull();
  });

  it("does NOT treat a matched route as a failure account", () => {
    // A matched route that still failed did so downstream of routing. Printing "matched" as the
    // cause would be an invention, and a confident one.
    expect(readFailureCause({ route_status: "matched" })).toBeNull();
    expect(readFailureCause({ route_status: "matched", fallback_reason: "x" })).not.toBeNull();
  });

  it("reports NO account as null, never as a blank pair", () => {
    // A producer that recorded nothing must not render as one that recorded an empty string.
    expect(readFailureCause({})).toBeNull();
    expect(readFailureCause(null)).toBeNull();
    expect(readFailureCause({ route_status: "   ", fallback_reason: "  " })).toBeNull();
  });

  it("the canvas tile no longer hides it — both mounts render one card", () => {
    const src = (require("node:fs") as typeof import("node:fs")).readFileSync(
      (require("node:path") as typeof import("node:path")).join(__dirname, "StageCard.tsx"),
      "utf8",
    );
    expect(src).toContain("<AttemptFailed artifact={artifact} />");
    // SCOPED TO THE TAG. A bare search for "compact" hits StageCard own unrelated density
    // mode ("the compact card") and fails against correct code — the co-occurrence trap that
    // has now bitten this repo five times. Assert the actual claim: no compact prop is passed
    // to THIS component.
    expect(src).not.toMatch(/<AttemptFailed[^>]*compact/);
  });
});

/**
 * THE CARD WAS REPORTING A TRUE ABSENCE IN THE WRONG FIELD.
 *
 * "No eligibility trace was recorded for this attempt" was honest and useless: the eligibility
 * trace IS empty when the gate PASSED and the engine then 500s. Nothing was excluded, so there
 * was nothing to trace — and the failure was never in that field. It is in
 * `resolved_intent.failure_cause`, which did not exist until 2026-09-14.
 *
 * ── FIXTURE PROVENANCE, stated because this file has been burned by it ────────────────────
 *
 * The payload below is invincible-agent-65's verbatim read of artifact-2-1789441260931 from the
 * 22:01 walk. I did NOT read it myself: the artifact store needs DB credentials this session is
 * denied, and the Electric shape is auth-gated by design. So this fixture agrees with THEIR
 * measurement, not independently with the producer — which is a weaker claim than the one made
 * by the fixtures above it, and is recorded here rather than left for someone to assume.
 */
describe("the engine's own account of the failure", () => {
  /** 65's verbatim read. Not a paraphrase, not a reconstruction. */
  const MEASURED = {
    exception: "HTTPError",
    status_code: 500,
    message:
      "500 Server Error: Internal Server Error for url: http://iagent-engine-lg:8098/graphs/fin_program_brief",
    endpoint: "http://iagent-engine-lg:8098/graphs/fin_program_brief",
    request_body: {
      query: "brief on how this program is doing",
      params: { program_id: "NP-MERIDIAN" },
    },
    body: "Internal Server Error",
  };
  const withCause = (failure_cause: unknown, over: Record<string, unknown> = {}) =>
    artifact({ routing: null, resolved_intent: { failure_cause }, ...over });

  it("renders the architect's line — status and endpoint, the two a reader acts on", () => {
    render(<AttemptFailed artifact={withCause(MEASURED)} />);
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el).not.toBeNull();
    expect(el.getAttribute("data-failure-kind")).toBe("answered");
    expect(el.textContent).toContain("HTTPError");
    expect(el.textContent).toContain("500");
    expect(el.textContent).toContain("/graphs/fin_program_brief");
  });

  it("reduces the endpoint to its PATH, not the host and port", () => {
    // A card-width line; the host is noise next to the route. The raw value survives when it
    // does not parse, because it is still the record of where the call went.
    render(<AttemptFailed artifact={withCause(MEASURED)} />);
    const line = document.querySelector("[data-engine-failure] p")!;
    expect(line.textContent).toContain("/graphs/fin_program_brief");
    expect(line.textContent).not.toContain("iagent-engine-lg:8098");
    expect(readEngineFailure({ failure_cause: { exception: "X", endpoint: "not a url" } })!.endpoint).toBe(
      "not a url",
    );
  });

  it("says THE ENGINE DID NOT ANSWER when there was no response", () => {
    // A timeout or DNS failure has no status and no body — the commonest infrastructure failure
    // carries the LEAST in the record. Rendering blanks would read as a malformed row instead
    // of as the diagnosis it is.
    render(
      <AttemptFailed
        artifact={withCause({ exception: "ConnectTimeout", message: "timed out", endpoint: "http://h:1/g/x" })}
      />,
    );
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el.getAttribute("data-failure-kind")).toBe("no_response");
    expect(el.textContent).toMatch(/did not answer/i);
    expect(el.getAttribute("data-failure-status")).toBeNull();
  });

  // iagent #659's route_intent cause, composed from Lane 1's packet of 2026-12-03 (the two early
  // failure cards); replace with a capture when one is served. It names an endpoint, so it is the
  // no_response kind, and its trace id was dropped there (gov, 2026-12-03).
  it("a call that got no response still says the step and trace the cause records", () => {
    render(
      <AttemptFailed
        artifact={withCause({
          exception: "route_intent_failed",
          message: "The question could not be read, so no answer was started. Ask it again.",
          where: "route_intent",
          step: "route_intent",
          trace_id: "t-659",
          endpoint: "/route_intent",
        })}
      />,
    );
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el.getAttribute("data-failure-kind")).toBe("no_response");
    expect(el.textContent).toContain("step route_intent · trace t-659");
  });

  it("an engine that answered still says the trace the cause records", () => {
    render(<AttemptFailed artifact={withCause({ ...MEASURED, trace_id: "t-500" })} />);
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el.getAttribute("data-failure-kind")).toBe("answered");
    expect(el.textContent).toContain("trace t-500");
  });

  it("a cause that records no step or trace draws no step line — the control", () => {
    render(
      <AttemptFailed
        artifact={withCause({ exception: "route_intent_failed", message: "m", endpoint: "/route_intent" })}
      />,
    );
    const text = document.querySelector("[data-engine-failure]")!.textContent!;
    expect(text).not.toContain("trace");
    expect(text).not.toContain("step ");
  });

  it("does NOT infer a response from the absence of one — the discriminating control", () => {
    // `status_code` present is the ONLY evidence the engine answered. Deriving "answered" from
    // anything else makes a timeout render as a status-less HTTP error, which is the opposite
    // diagnosis and sends a reader to the wrong service.
    expect(readEngineFailure({ failure_cause: { exception: "E", body: "oops", endpoint: "http://h:1/g/x" } })!.kind).toBe(
      "no_response",
    );
    expect(readEngineFailure({ failure_cause: { exception: "E", status_code: 422 } })!.kind).toBe(
      "answered",
    );
  });

  // The BFF's own causes name no endpoint (`gateway.py`: generate_dagster_stream, seed_panel_dispatch).
  it("a cause the server recorded about its own run is not an engine that did not answer", () => {
    render(
      <AttemptFailed
        artifact={withCause({
          exception: "seed_declined",
          message: "The panel could not be opened.",
          where: "seed_panel_dispatch",
          step: "verifying_route",
          trace_id: "t-9",
        })}
      />,
    );
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el.getAttribute("data-failure-kind")).toBe("recorded");
    expect(el.textContent).toBe("The panel could not be opened. — seed_declinedstep verifying_route · trace t-9");
  });

  // The keys of iagent #649 at `eaa89b8e`, composed from its diff; replace with a capture when one is served.
  it("a stalled answer says its message, cause, step, trace and how long nothing moved", () => {
    render(
      <AttemptFailed
        artifact={withCause({
          exception: "answer_run_stalled",
          message: "The answer stopped making progress.",
          where: "answer_stream_stalled",
          step: "locate_subject",
          trace_id: "t-9",
          stalled_s: 390,
        })}
      />,
    );
    expect(document.querySelector("[data-engine-failure]")!.textContent).toBe(
      "The answer stopped making progress. — answer_run_stalledstep locate_subject · trace t-9 · nothing moved for 390 s",
    );
  });

  it("a recorded cause with only a name says the name once, and draws no step line", () => {
    render(<AttemptFailed artifact={withCause({ exception: "KeyError", where: "generate_dagster_stream" })} />);
    expect(document.querySelector("[data-engine-failure]")!.textContent).toBe("KeyError");
  });

  it("renders NoOutcomeRecorded as a pipeline fault, not an engine fault", () => {
    // Nothing failed downstream: the turn ended without recording an outcome, and the repair is
    // in the pipeline. Reading it as a 500 sends someone to an engine that never misbehaved.
    render(<AttemptFailed artifact={withCause({ exception: "NoOutcomeRecorded", message: "silent turn" })} />);
    const el = document.querySelector("[data-engine-failure]")!;
    expect(el.getAttribute("data-failure-kind")).toBe("no_outcome");
    expect(el.textContent).toMatch(/recorded no outcome/i);
    expect(el.textContent).not.toMatch(/did not answer/i);
  });

  describe("the server's cause when one was sent, never the marker (architect, 2026-12-02)", () => {
    /** `gateway.py`'s backstop dict, at 62b4f52c. */
    const NO_CAUSE = {
      exception: "NoCauseRecorded",
      message: "the turn ended FAILED and the path that failed it recorded no cause.",
      where: "bff",
      route_status: "matched",
      engine_name: null,
      endpoint_url: null,
    };
    const STALLED = { message: "The answer stopped making progress.", cause: "answer_run_stalled", failedStep: "compose", traceId: "t-1" };
    const turn = (artifactId: string, pipelineError?: typeof STALLED) =>
      useInterviewStore.setState({
        messages: [{ id: "m", role: "agent", content: "", timestamp: "", artifactId, pipelineError } as never],
      });
    afterEach(() => useInterviewStore.getState().reset());
    const $ = (s: string) => document.querySelector(s);

    it("nothing sent: says no cause was recorded, in words, and blames no engine", () => {
      render(<AttemptFailed artifact={withCause(NO_CAUSE)} />);
      expect($("[data-failure-no-cause]")?.textContent).toBe("The server recorded no cause for this failure.");
      expect($("[data-engine-failure]")).toBeNull();
      // One line for one fact: the missing cause is said, and the missing trace is not said beside it.
      expect($("[data-failure-untraced]"), "untraced beside no-cause").toBeNull();
      expect(document.body.textContent).not.toMatch(/NoCauseRecorded|did not answer/i);
    });

    it("the stream said why: its message, cause, step and trace id, and no 'no cause' line", () => {
      turn(artifact().id, STALLED);
      render(<AttemptFailed artifact={withCause(NO_CAUSE)} />);
      expect($("[data-stream-failure]")?.textContent).toBe(
        "The answer stopped making progress. — answer_run_stalledstep compose · trace t-1",
      );
      expect($("[data-failure-no-cause]")).toBeNull();
      expect($("[data-failure-untraced]"), "untraced beside the stream's cause").toBeNull();
      expect(document.body.textContent).not.toMatch(/NoCauseRecorded/);
    });

    it("the cause the artifact records wins over the stream's", () => {
      turn(artifact().id, STALLED);
      render(<AttemptFailed artifact={withCause(MEASURED)} />);
      expect($("[data-engine-failure]")?.textContent).toContain("HTTPError");
      expect($("[data-stream-failure]")).toBeNull();
    });

    it("another turn's error is not this artifact's, and an answer that did not fail draws none", () => {
      turn("artifact-other", STALLED);
      render(<AttemptFailed artifact={withCause(NO_CAUSE)} />);
      expect($("[data-stream-failure]")).toBeNull();
      cleanup();
      turn(artifact().id, STALLED);
      const { container } = render(<AttemptFailed artifact={withCause(NO_CAUSE, { status: "complete" })} />);
      expect(container.textContent).toBe("");
    });
  });

  it("treats an ABSENT cause as no cause — never as an empty one", () => {
    expect(readEngineFailure({})).toBeNull();
    expect(readEngineFailure({ failure_cause: null })).toBeNull();
    expect(readEngineFailure(null)).toBeNull();
    // A dict carrying neither exception nor message is not an account of anything.
    expect(readEngineFailure({ failure_cause: { endpoint: "http://h/x" } })).toBeNull();
  });

  it("puts what CAME BACK before what the router considered", () => {
    // A reader on a failed card wants the response before the candidate list. Order, asserted
    // as order — presence of both would pass a card that still buries it.
    render(
      <AttemptFailed
        artifact={withCause(MEASURED, {
          routing: { route_status: "no_match", excluded: [{ uri: "a:X", gate: "domain" }] },
        })}
      />,
    );
    const engine = document.querySelector("[data-engine-failure]")!;
    const cause = document.querySelector("[data-failure-cause]")!;
    const list = document.querySelector("[data-failure-exclusions]")!;
    expect(engine.compareDocumentPosition(cause) & 4).toBeTruthy();
    expect(cause.compareDocumentPosition(list) & 4).toBeTruthy();
  });

  it("a failure explained ONLY by the engine is EXPLAINED — not 'no trace'", () => {
    // This is the defect being repaired: gate passed, nothing excluded, engine 500d, and the
    // card announced that no trace existed.
    render(<AttemptFailed artifact={withCause(MEASURED)} />);
    expect(document.querySelector("[data-failure-untraced]")).toBeNull();
  });

  it("carries the request body AS SENT, so a 422 is one look instead of two", () => {
    render(<AttemptFailed artifact={withCause(MEASURED)} />);
    const body = document.querySelector("[data-failure-request-body]")!;
    expect(body).not.toBeNull();
    expect(body.textContent).toContain("NP-MERIDIAN");
  });
});

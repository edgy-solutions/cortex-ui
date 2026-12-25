/**
 * AN UNDECLARED TASK KIND GETS NO VERBS.
 *
 * ── THE HOLE ──────────────────────────────────────────────────────────────────────────────
 *
 * This card offered Approve and Reject to EVERY kind that reached it — and an unregistered kind
 * reaches it BY DEFAULT, because `taskKindRegistry`'s fallback archetype is APPROVAL_TASK. So
 * any task species nobody had declared arrived here and was handed two buttons.
 *
 * Not a labelling problem. Pressing one posts a decision through `/act`, and ADR-0034 archives
 * decision records immutably as promotion evidence, so the cost of guessing is a permanent
 * record of a judgement the data may not represent. "Approve" on *this notice could not be
 * prepared for review* is the case that produced the TRIAGE_TASK species, and it shipped
 * exactly this way.
 *
 * ── WHAT THIS SEAL CANNOT DISTINGUISH ─────────────────────────────────────────────────────
 *
 * It cannot tell a kind that is undeclared because nobody has registered it yet from one that
 * is undeclared because the registry itself failed to load — both render the same refusal, and
 * both are correctly refused. The difference matters for the REPAIR, not for the affordance,
 * and the registry is a module constant today so the second case is not reachable. When the
 * served `TaskKind` row replaces it, that distinction becomes real (fetched-and-absent versus
 * could-not-fetch, the split this codebase keeps finding) and it will need its own state here.
 *
 * It also cannot tell whether `/act` would have ACCEPTED the decision. It asserts what the card
 * offers, never what the backend permits — `_VERBS_BY_KIND` is the other half of this pair and
 * lives in another repo.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const actOnHumanTask = vi.fn();
vi.mock("@/api/client", () => ({
  actOnHumanTask: (...a: unknown[]) => actOnHumanTask(...a),
}));
const fetchReviewShapes = vi.fn();
vi.mock("@/lib/ingestTransport", async () => ({
  ...(await vi.importActual<typeof import("@/lib/ingestTransport")>("@/lib/ingestTransport")),
  fetchReviewShapes: (...a: unknown[]) => fetchReviewShapes(...a),
  fetchIngestSource: vi.fn(() => new Promise(() => {})),
  fetchIngestExtraction: vi.fn(() => new Promise(() => {})),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/useTaskArtifactSync", () => ({ markTaskResolvedByTaskId: vi.fn() }));

import { toast } from "sonner";
import { markTaskResolvedByTaskId } from "@/lib/useTaskArtifactSync";

import { ApprovalTaskCard, type ApprovalTaskPayload } from "./ApprovalTaskCard";
import { readTaskDeclaration, NO_DECLARATION_SERVED } from "@/lib/taskDeclaration";
import { useTaskKindStore } from "@/store/useTaskKindStore";
import { humanTaskFromRow } from "@/lib/seedHumanTasks";
import { taskToArtifact } from "@/lib/taskArtifact";
import { resetReviewShapesCache } from "./useReviewShapes";
import { REVIEW_SHAPES_FIXTURE } from "@/lib/reviewShapesFixture";
import { fixtureDocumentReviewPayload } from "@/lib/documentReviewFixture";
import { fixturePromotionPayload } from "@/lib/promotionReviewFixture";
import { StructuralRefusalDetail_error } from "@/api/generated/bff";
import { SignInRequiredError, SIGN_IN_LINE } from "@/auth/authGate";

// The kinds these tests treat as served-declared (their own list, NOT cortex's display table: 2026-10-30 the
// card no longer reads that table). A declared kind is handed the declaration the server would serve for it: with none, the card fails closed
// (architect 2026-10-30), so a test that merely needs buttons must be given a declaration. Tests ABOUT
// the absence override it with `declaration: undefined`.
const SERVED_KINDS = new Set(["grouped_review", "pcn_disposition", "access_request", "workflow_ack", "extraction_refusal", "document_empty_confirm"]);
const declFor = (kind: string) =>
  SERVED_KINDS.has(kind)
    ? { kind, declared: true, archetype: "APPROVAL_TASK", badge: "", title: "", accepts: ["approved", "rejected"], reason_required: [] as string[] }
    : undefined;

const task = (kind: string, over: Partial<ApprovalTaskPayload> = {}): ApprovalTaskPayload => ({
  task_id: "t1",
  declaration: declFor(kind),
  kind,
  task_state: "pending",
  title: "Approve the thing",
  summary: "A summary of the thing",
  audience: "stewards",
  requested_by: "bob",
  subject_ref: null,
  ...over,
});

beforeEach(() => {
  actOnHumanTask.mockReset();
  fetchReviewShapes.mockReset();
  resetReviewShapesCache();
  vi.mocked(toast.error).mockReset();
  vi.mocked(markTaskResolvedByTaskId).mockReset();
});
afterEach(cleanup);

const buttons = () =>
  screen.queryAllByRole("button").map((b) => (b.textContent ?? "").trim());

/**
 * The VERBS offered, read off `data-verb` rather than the label text.
 *
 * Labels are now the declaration's verbs verbatim — "Approved", not "Approve" — because the word
 * on the button is the word that gets POSTED and archived, and on a risk acceptance the reader
 * must see `accepted` rather than a generic approval. That makes label text the wrong selector
 * twice over: it moves with wording, and "Approved" CONTAINS "Approve", so a substring assertion
 * passes whether or not the right verb is on offer.
 */
const verbs = () =>
  [...document.querySelectorAll("[data-verb]")].map((b) => b.getAttribute("data-verb"));

describe("a DECLARED kind keeps its verbs", () => {
  it("offers Approve and Reject", () => {
    // The positive control, and it carries the whole file: a card that showed no buttons for
    // anything would pass every refusal assertion below.
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    expect(verbs()).toEqual(["approved", "rejected"]);
    expect(document.querySelector("[data-undeclared-kind]")).toBeNull();
  });

  it("still acts through the sealed bridge", async () => {
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={task("access_request")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    // The third argument is the reason, empty when the verb does not require one. Passed
    // always rather than conditionally, so the bridge has one shape.
    expect(actOnHumanTask).toHaveBeenCalledWith("t1", "approved", "");
  });
});

describe("an UNDECLARED kind gets none", () => {
  // UNDECLARED is claimed only off a LOADED menu that lacks the kind (architect 2026-10-30), so seed one.
  beforeEach(() => useTaskKindStore.setState({ status: "loaded", byKind: {} }));
  afterEach(() => useTaskKindStore.setState({ status: "idle", byKind: {} }));

  it("renders no Approve and no Reject", () => {
    render(<ApprovalTaskCard task={task("some_kind_nobody_declared")} />);
    expect(buttons()).toEqual([]);
  });

  it("says which kind it could not place, INSIDE the refusal", () => {
    // A card that just dropped the buttons would look like a task already decided. The refusal
    // has to be legible or it reads as a different state entirely.
    //
    // SCOPED TO THE REFUSAL BLOCK, and the first version was not. It asserted the kind appeared
    // in `document.body` — and the kind is ALSO printed in the card header two lines up, so
    // stripping it out of the refusal left the assertion passing. A mutation that removed the
    // name from the message survived. The instrument and the subject sharing a surface: the
    // check has to ask the element that makes the claim, not the page that contains it.
    render(<ApprovalTaskCard task={task("some_kind_nobody_declared")} />);
    const refusal = document.querySelector("[data-undeclared-kind]")!;
    expect(refusal).not.toBeNull();
    expect(refusal.textContent).toMatch(/unknown species here/i);
    expect(refusal.textContent).toContain("some_kind_nobody_declared");
    // Positive control that the scoping is real: the header carries it too, so an unscoped
    // assertion could never have failed.
    expect(document.body.textContent).toContain("some_kind_nobody_declared");
  });

  it("is NOT a disabled button — that would still claim the species", () => {
    // A greyed Approve says "this IS an approval, you merely cannot do it right now", which is
    // the claim that has no declaration behind it. There must be no approve/reject control at
    // all, enabled or otherwise.
    render(<ApprovalTaskCard task={task("some_kind_nobody_declared")} />);
    expect(verbs()).toEqual([]);
    expect(document.querySelectorAll("button")).toHaveLength(0);
  });

  it("cannot act even if something reaches the handler", () => {
    // Belt and braces on the thing that matters: no path from this render posts a decision.
    render(<ApprovalTaskCard task={task("some_kind_nobody_declared")} />);
    for (const b of screen.queryAllByRole("button")) fireEvent.click(b);
    expect(actOnHumanTask).not.toHaveBeenCalled();
  });

  it("still READS the task in full — only deciding needs a declaration", () => {
    // Refusing to show the task would be a second, larger claim: that the row is untrustworthy.
    // It is not. Nothing knows what its decisions MEAN.
    render(<ApprovalTaskCard task={task("some_kind_nobody_declared")} />);
    expect(screen.getByText("Approve the thing")).toBeTruthy();
    expect(screen.getByText("A summary of the thing")).toBeTruthy();
    expect(document.body.textContent).toContain("bob");
  });
});

describe("the default-deny survives a hostile kind string", () => {
  // UNDECLARED is claimed only off a LOADED menu that lacks the kind (architect 2026-10-30), so seed one.
  beforeEach(() => useTaskKindStore.setState({ status: "loaded", byKind: {} }));
  afterEach(() => useTaskKindStore.setState({ status: "idle", byKind: {} }));

  it("a prototype key is NOT a declared kind", () => {
    // `kind` is a PROJECTION FIELD — it arrives from data. `REGISTRY["constructor"]` walks
    // Object.prototype and returns a function, which once made builtins report as registered
    // kinds. That bug reached the badge; reaching THIS check would hand two buttons to a task
    // species that does not exist.
    for (const hostile of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const { unmount } = render(<ApprovalTaskCard task={task(hostile)} />);
      expect(buttons(), hostile).toEqual([]);
      expect(document.querySelector("[data-undeclared-kind]"), hostile).not.toBeNull();
      unmount();
    }
  });

  it("an empty kind is undeclared, not a default approval", () => {
    render(<ApprovalTaskCard task={task("")} />);
    expect(buttons()).toEqual([]);
  });
});

/**
 * WHERE "unknown species" COMES FROM (architect 2026-10-30, "isRegisteredKind reads /task_kinds"): the served
 * menu, only once LOADED. Cortex's display table (`workflow_ack` has a row, `a_kind_nobody_declared` has none)
 * must change nothing in either direction.
 */
describe("undeclared is the served menu's verdict, not cortex's table", () => {
  afterEach(() => useTaskKindStore.setState({ status: "idle", byKind: {} }));
  const bare = (kind: string) => ({ ...task(kind), declaration: undefined });

  for (const kind of ["workflow_ack", "a_kind_nobody_declared"]) {
    it(`LOADED menu lacking ${kind}: undeclared, no declaration served, no verbs`, () => {
      useTaskKindStore.setState({ status: "loaded", byKind: {} });
      render(<ApprovalTaskCard task={bare(kind)} />);
      expect(document.querySelector("[data-undeclared-kind]")).not.toBeNull();
      expect(document.querySelector("[data-no-declaration]")).not.toBeNull();
      expect(document.querySelectorAll("[data-verb]")).toHaveLength(0);
      expect(buttons()).toEqual([]);
    });

    for (const status of ["idle", "loading", "unreachable"] as const) {
      it(`${status} menu, ${kind}: no claim of unknown species, still fails closed`, () => {
        useTaskKindStore.setState({ status, byKind: {} });
        render(<ApprovalTaskCard task={bare(kind)} />);
        expect(document.querySelector("[data-undeclared-kind]")).toBeNull();
        expect(document.querySelector("[data-no-declaration]")).not.toBeNull();
        expect(document.querySelectorAll("[data-verb]")).toHaveLength(0);
      });
    }
  }
});

/**
 * THE VERBS ARE THE DECLARATION'S, IN ITS ORDER.
 *
 * The interim table held five kinds. The deployment declares eight, six of them APPROVAL_TASK,
 * and cortex had never heard of the six `risk_acceptance_*` species — so every one drew "unknown
 * species here" with no buttons. Extending the table would not have fixed it either: a High
 * acceptance takes `accepted` and the gate REFUSES `approved`, because an approval says the
 * artifact is in order while an acceptance says a named authority is taking the residual risk.
 *
 * ── WHAT THESE SEALS CANNOT DISTINGUISH ───────────────────────────────────────────────────
 *
 * They cannot tell whether the gate would ACCEPT the verb pressed. They assert what the card
 * offers and posts, never what the server permits — the declaration is the only claim available
 * on this side, and trusting it is the point.
 *
 * They also cannot see the two-surface split (the task row versus the kinds endpoint). The card
 * is handed a declaration; where it came from is the caller's business.
 */
describe("the served declaration decides the verbs", () => {
  /** A High risk acceptance, exactly as the read path returns it. */
  const HIGH = {
    kind: "risk_acceptance_high",
    declared: true,
    archetype: "APPROVAL_TASK",
    badge: "ACCEPT",
    title: "Risk acceptance (high)",
    accepts: ["accepted", "rejected", "returned_for_rework"],
    reason_required: ["accepted"],
  };

  it("offers the declared verbs for a kind the interim table never knew", () => {
    // The whole point: this species was undecidable in cortex an hour ago.
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_high"), declaration: HIGH }} />);
    expect(verbs()).toEqual(["accepted", "rejected", "returned_for_rework"]);
    expect(document.querySelector("[data-undeclared-kind]")).toBeNull();
  });

  it("offers `accepted` and NOT the generic `approved`", () => {
    // The gate refuses `approved` for this species, so a card offering it offers a verb nobody
    // can submit — and the label must show the word being archived.
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_high"), declaration: HIGH }} />);
    expect(verbs()).toContain("accepted");
    expect(verbs()).not.toContain("approved");
  });

  it("keeps the DECLARATION's order, never sorted", () => {
    // Asserted on a declared order that is NOT alphabetical — otherwise a sort passes the test.
    const shuffled = { ...HIGH, accepts: ["returned_for_rework", "accepted", "rejected"] };
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_high"), declaration: shuffled }} />);
    expect(verbs()).toEqual(["returned_for_rework", "accepted", "rejected"]);
  });

  it("posts the declared verb, with the reason", () => {
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_high"), declaration: HIGH }} />);
    fireEvent.change(document.querySelector("[data-reason-input]")!, {
      target: { value: "residual accepted by CE" },
    });
    fireEvent.click(document.querySelector('[data-verb="accepted"]')!);
    expect(actOnHumanTask).toHaveBeenCalledWith("t1", "accepted", "residual accepted by CE");
  });
});

describe("a reason-required verb is not submitted without one", () => {
  const DISMISS = {
    kind: "hazard_link_review",
    declared: true,
    archetype: "GROUPED_REVIEW",
    badge: "LINK",
    title: "Hazard link review",
    accepts: ["linked", "new_hazard", "dismissed"],
    reason_required: ["dismissed", "new_hazard"],
  };

  /*
   * WHICH GUARD THIS TEST ACTUALLY EXERCISES, because there are two and they are not equal.
   *
   * The button carries `disabled`, and a disabled button never fires its handler — so this
   * asserts the DISABLED STATE, and the guard inside `act()` is unreachable from the UI. A
   * mutation deleting that guard survives, and it is redundancy rather than blindness: it is
   * the thing that still refuses if anyone later removes `disabled`, or calls the handler
   * programmatically. Both kept; noted so a passing test here is not read as proof of the
   * second one.
   */
  it("BLOCKS the verb until a reason is given, and posts nothing", () => {
    // Dismissing a reported hazard with no stated rationale is the erasure this domain cares
    // about most. The gate refuses it; a card that posted anyway would turn a declared
    // requirement into a server error the reader cannot act on.
    render(<ApprovalTaskCard task={{ ...task("hazard_link_review"), declaration: DISMISS }} />);
    fireEvent.click(document.querySelector('[data-verb="dismissed"]')!);
    expect(actOnHumanTask).not.toHaveBeenCalled();
  });

  it("allows it once a reason is typed", () => {
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={{ ...task("hazard_link_review"), declaration: DISMISS }} />);
    fireEvent.change(document.querySelector("[data-reason-input]")!, {
      target: { value: "duplicate of H-114" },
    });
    fireEvent.click(document.querySelector('[data-verb="dismissed"]')!);
    expect(actOnHumanTask).toHaveBeenCalledWith("t1", "dismissed", "duplicate of H-114");
  });

  it("does NOT block a verb that requires no reason", () => {
    // The control. A card gating every verb on the reason field would satisfy the assertions
    // above while making `linked` unreachable.
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={{ ...task("hazard_link_review"), declaration: DISMISS }} />);
    fireEvent.click(document.querySelector('[data-verb="linked"]')!);
    expect(actOnHumanTask).toHaveBeenCalledWith("t1", "linked", "");
  });

  it("offers NO reason field when no declared verb requires one", () => {
    // Otherwise every card grows an input nobody needs, and the field stops meaning anything.
    const noReason = { ...DISMISS, reason_required: [] as string[] };
    render(<ApprovalTaskCard task={{ ...task("hazard_link_review"), declaration: noReason }} />);
    expect(document.querySelector("[data-reason-input]")).toBeNull();
  });
});

describe("the two absences stay distinguishable", () => {
  it("DECLARED with no verbs says so — not 'unknown species'", () => {
    // Bare `risk_acceptance` is undeclared on purpose (the species are per authority level), but
    // a declared species accepting nothing is a different fact: the mesh has it, and it is not
    // decided on this surface. Different repairs, so different renderings.
    const empty = {
      kind: "something_declared",
      declared: true,
      archetype: "APPROVAL_TASK",
      badge: "X",
      title: "X",
      accepts: [] as string[],
      reason_required: [] as string[],
    };
    render(<ApprovalTaskCard task={{ ...task("something_declared"), declaration: empty }} />);
    expect(document.querySelector("[data-declared-no-verbs]")).not.toBeNull();
    expect(document.querySelector("[data-undeclared-kind]")).toBeNull();
    expect(verbs()).toEqual([]);
  });

  it("NOT DECLARED says unknown species, even with the field present", () => {
    const undeclared = {
      kind: "totally_made_up",
      declared: false,
      archetype: "",
      badge: "",
      title: "",
      accepts: [] as string[],
      reason_required: [] as string[],
    };
    render(<ApprovalTaskCard task={{ ...task("totally_made_up"), declaration: undeclared }} />);
    expect(document.querySelector("[data-undeclared-kind]")).not.toBeNull();
    expect(document.querySelector("[data-declared-no-verbs]")).toBeNull();
  });

  it("a MISSING declaration on a registered kind fails closed: no verbs, 'no declaration served', not 'undeclared'", () => {
    // Architect 2026-10-30: no declaration means no actions; the old seed verbs were a hard-coded case.
    render(<ApprovalTaskCard task={{ ...task("pcn_disposition"), declaration: undefined }} />);
    expect(verbs()).toEqual([]);
    expect(buttons()).toEqual([]);
    expect(document.querySelector("[data-no-declaration]")?.textContent).toBe(NO_DECLARATION_SERVED);
    expect(document.querySelector("[data-undeclared-kind]")).toBeNull();
    expect(document.querySelector("[data-declared-no-verbs]")).toBeNull();
  });
});

/**
 * THE READER REFUSES WHAT IT CANNOT TRUST, and two of these are the producer's own near-misses.
 *
 * Added because a mutation survey found the fixtures above could not reach them: every
 * declaration in them is well-formed, so the guards that matter were untested.
 */
describe("the declaration reader refuses a shape it cannot trust", () => {
  it("drops a reason_required verb that is NOT in accepts — the producer's first defect", () => {
    // Their read path's first version returned the kind-blind GLOBAL set, so bare
    // `risk_acceptance` came back `accepts: []` with `reason_required: ['accepted',
    // 'acknowledged']` — two verbs required to carry a reason on a species that accepts nothing.
    // Rendering that is a reason box for verbs nobody can submit.
    //
    // Re-applied on this side rather than trusted, because this reader is the thing that would
    // draw the field. Their own subset seal was green throughout: it reads the SOURCE and this
    // reads the PROJECTION, and an invariant true of a source is not automatically true of
    // every projection of it.
    const d = readTaskDeclaration({
      kind: "risk_acceptance",
      declared: true,
      accepts: [],
      reason_required: ["accepted", "acknowledged"],
    })!;
    expect(d.accepts).toEqual([]);
    expect([...d.reasonRequired]).toEqual([]);
  });

  it("keeps the reason_required verbs that ARE in accepts — the control", () => {
    // Without this, an intersection that returned nothing would pass the test above while
    // losing every legitimate requirement.
    const d = readTaskDeclaration({
      kind: "hazard_link_review",
      declared: true,
      accepts: ["linked", "new_hazard", "dismissed"],
      reason_required: ["dismissed", "new_hazard", "not_a_verb_here"],
    })!;
    expect([...d.reasonRequired].sort()).toEqual(["dismissed", "new_hazard"]);
  });

  it("REFUSES a declaration with no `declared` field rather than guessing", () => {
    // `declared` is the field that separates "the mesh has no such species" from "this species
    // decides nothing here". Guessing true claims a declaration nobody sent; guessing false
    // reports a species as unknown on the strength of a missing boolean. Null means "no
    // declaration to read", which is the honest third thing.
    expect(readTaskDeclaration({ kind: "x", accepts: ["approved"] })).toBeNull();
    expect(readTaskDeclaration({ kind: "x", declared: "yes", accepts: [] })).toBeNull();
  });

  it("REFUSES a declaration that cannot name its own species", () => {
    expect(readTaskDeclaration({ declared: true, accepts: ["approved"] })).toBeNull();
    expect(readTaskDeclaration({ kind: "   ", declared: true, accepts: [] })).toBeNull();
  });

  it("accepts a well-formed one — the positive control for all four refusals", () => {
    const d = readTaskDeclaration({
      kind: "risk_acceptance_high",
      declared: true,
      archetype: "APPROVAL_TASK",
      accepts: ["accepted", "rejected"],
      reason_required: ["accepted"],
    });
    expect(d).not.toBeNull();
    expect(d!.accepts).toEqual(["accepted", "rejected"]);
  });

  it("preserves accepts ORDER and drops duplicates", () => {
    const d = readTaskDeclaration({
      kind: "k",
      declared: true,
      accepts: ["returned_for_rework", "accepted", "returned_for_rework", ""],
    })!;
    expect(d.accepts).toEqual(["returned_for_rework", "accepted"]);
  });

  it("says nothing about a non-record", () => {
    for (const junk of [null, undefined, 42, "declared", []]) {
      expect(readTaskDeclaration(junk), String(junk)).toBeNull();
    }
  });
});

/**
 * CAPTURED FROM THE SERVING POD — `declaration_for(...)` on `cortex-bff`, fleet `a45a8dd`.
 *
 * The fixtures above were written from a spec in a message. These are what the deployment
 * actually returns, read in-process because `/task_kinds` requires auth over HTTP. Two things
 * differed from the spec and neither was in the description:
 *
 *   `archetype`, `badge`, `title` come back **null** for an undeclared kind — not absent, not
 *   empty string. The reader coerces them, and a reader that spread them into a template
 *   would have printed "null" into a badge.
 *
 *   `risk_acceptance_high` requires a reason for TWO verbs, not one. The single-verb fixture
 *   would still have passed every assertion, which is the ordinary way a fixture drifts from
 *   the payload it stands for.
 *
 * A fixture written from a description is a second-hand account of the wire. This file is the
 * wire.
 */
describe("the live declarations, captured", () => {
  const LIVE = {
    hazard_link_review: {
      kind: "hazard_link_review",
      declared: true,
      archetype: "GROUPED_REVIEW",
      badge: "LINK",
      title: "Hazard link review",
      accepts: ["linked", "new_hazard", "dismissed"],
      reason_required: ["dismissed", "new_hazard"],
    },
    risk_acceptance_high: {
      kind: "risk_acceptance_high",
      declared: true,
      archetype: "APPROVAL_TASK",
      badge: "ACCEPT-H",
      title: "High risk acceptance",
      accepts: ["accepted", "rejected", "returned_for_rework"],
      reason_required: ["accepted", "rejected"],
    },
    pcn_disposition: {
      kind: "pcn_disposition",
      declared: true,
      archetype: "APPROVAL_TASK",
      badge: "DISPOSE",
      title: "PCN disposition",
      accepts: ["approved", "rejected"],
      reason_required: [],
    },
    risk_acceptance: {
      kind: "risk_acceptance",
      declared: false,
      archetype: null,
      badge: null,
      title: null,
      accepts: [],
      reason_required: [],
    },
  };

  it("renders the High acceptance's three verbs, in the declared order", () => {
    render(
      <ApprovalTaskCard
        task={{ ...task("risk_acceptance_high"), declaration: LIVE.risk_acceptance_high }}
      />,
    );
    expect(verbs()).toEqual(["accepted", "rejected", "returned_for_rework"]);
    expect(verbs()).not.toContain("approved");
  });

  it("requires a reason for BOTH verbs that declare one", () => {
    // The live row requires it for `accepted` AND `rejected`. A fixture with one would pass
    // every assertion while leaving the second unchecked.
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(
      <ApprovalTaskCard
        task={{ ...task("risk_acceptance_high"), declaration: LIVE.risk_acceptance_high }}
      />,
    );
    fireEvent.click(document.querySelector('[data-verb="rejected"]')!);
    expect(actOnHumanTask).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('[data-verb="returned_for_rework"]')!);
    expect(actOnHumanTask).toHaveBeenCalledWith("t1", "returned_for_rework", "");
  });

  it("draws NULL archetype/badge/title without printing them", () => {
    // They arrive as null rather than absent. A reader that spread them into a template would
    // put the word "null" in a badge.
    render(
      <ApprovalTaskCard task={{ ...task("risk_acceptance"), declaration: LIVE.risk_acceptance }} />,
    );
    expect(document.body.textContent).not.toContain("null");
    expect(document.querySelector("[data-undeclared-kind]")).not.toBeNull();
  });

  it("pcn_disposition is unchanged by the declaration arriving", () => {
    // The species that already worked through the interim table. Its declaration must produce
    // the same two buttons in the same order, or the read path is a regression for the one
    // kind that was fine.
    const { unmount } = render(<ApprovalTaskCard task={task("pcn_disposition")} />);
    const fallback = verbs();
    unmount();
    render(
      <ApprovalTaskCard
        task={{ ...task("pcn_disposition"), declaration: LIVE.pcn_disposition }}
      />,
    );
    expect(verbs()).toEqual(fallback);
    expect(document.querySelector("[data-reason-input]")).toBeNull();
  });

  it("the hazard review's declared order is NOT its sorted order — the non-degenerate case", () => {
    // Sorted is [dismissed, linked, new_hazard]; declared is [linked, new_hazard, dismissed].
    // Every deployed APPROVAL_TASK declaration is alphabetical by accident, so this is the only
    // live row on which a sorting card and an order-preserving card differ at all.
    const d = readTaskDeclaration(LIVE.hazard_link_review)!;
    expect(d.accepts).toEqual(["linked", "new_hazard", "dismissed"]);
    expect(d.accepts).not.toEqual([...d.accepts].sort());
  });

  it("every live declaration survives the reader", () => {
    // The floor. A reader that returned null for these would make every assertion above vacuous
    // by never rendering anything at all.
    for (const [name, raw] of Object.entries(LIVE)) {
      const d = readTaskDeclaration(raw);
      expect(d, name).not.toBeNull();
      expect(d!.kind, name).toBe(name);
    }
  });
});

/**
 * HAZ-1003, AS SERVED AT REV 171 — `sessions/2026-10-04-payload-haz-1003-human-task-row-rev-171.json`
 * (caller bob, `GET /me/human_tasks`, 2 of 18 total rows). Loaded, never inlined, never prints a
 * token (the capture is already scrubbed).
 *
 * ── THE ROW READER — THROUGH THE PRODUCTION PATH ──────────────────────────────────────────
 *
 * `fetchMyHumanTasks` (src/api/client.ts:116, no validation — `Array<Record<string, unknown>>`)
 * → `humanTaskFromRow` (EXPORTED, src/lib/seedHumanTasks.ts — extracted from `seedFromRest`'s own
 * inline mapping so this seal calls the same function the live seed runs) → `taskToArtifact`
 * (exported, src/lib/taskArtifact.ts) → the `APPROVAL_TASK` component `taskComponents` produced →
 * `SemanticInterpreter.tsx:542`'s `<ApprovalTaskCard task={comp.task}/>`. Every row below goes
 * through that exact chain; nothing here hand-attaches a declaration.
 *
 * FIXED 2026-10-04: `taskComponents`'s `base` (taskArtifact.ts) now carries `declaration:
 * task.declaration` through, `HumanTask` (useHumanTaskStore.ts) has the slot, and
 * `humanTaskFromRow` carries the row's `declaration` ONLY when the row has the key. Before this,
 * the row's own declaration was dropped before the card ever saw it — this seal is what proves
 * it no longer is.
 */
describe("HAZ-1003 human task row, as served (rev 171, caller bob)", () => {
  interface HazRow {
    task_id: string;
    kind: string;
    status: string;
    title: string;
    summary: string;
    audience: string;
    requested_by: string;
    subject_ref: string;
    payload: Record<string, unknown>;
    declaration: unknown;
  }
  interface HazCapture {
    caller: string;
    total_rows: number;
    haz_1003_rows: HazRow[];
    note: string;
  }

  const capture = JSON.parse(
    readFileSync(
      join(__dirname, "../../../fixtures/captures/2026-10-04-payload-haz-1003-human-task-row-rev-171.json"),
      "utf8",
    ),
  ) as HazCapture;

  // CRITICAL: the registry must hold NO declaration for risk_acceptance_medium here, or
  // `fromKinds` (the registry fallback) masks whether the ROW's own declaration made it through
  // `humanTaskFromRow` → `taskComponents` → the card. `"idle"` matches this file's other resets
  // (e.g. "the audience and the kind contradict each other", above).
  beforeEach(() => {
    useTaskKindStore.setState({ status: "idle", byKind: {} });
  });

  /** The row, through the REAL pipeline: `humanTaskFromRow` → `taskToArtifact` → the
   *  `APPROVAL_TASK` component's `task`, the same object `SemanticInterpreter` hands the card. */
  function approvalPayloadFor(row: HazRow): ApprovalTaskPayload {
    const task = humanTaskFromRow(row as unknown as Record<string, unknown>);
    expect(task, `humanTaskFromRow refused ${row.task_id}`).not.toBeNull();
    const artifact = taskToArtifact(task!);
    const components = (artifact.rendered_output?.components ?? []) as Array<{
      archetype?: string;
      task?: unknown;
    }>;
    const approval = components.find((c) => c.archetype === "APPROVAL_TASK");
    expect(approval, `no APPROVAL_TASK component for ${row.task_id}`).toBeTruthy();
    return approval!.task as ApprovalTaskPayload;
  }

  it("the capture carries exactly two HAZ-1003 rows, caller bob", () => {
    expect(capture.caller).toBe("bob");
    expect(capture.haz_1003_rows).toHaveLength(2);
  });

  it("BOTH rows render through ApprovalTaskCard: exactly accepted/rejected/returned_for_rework, in order, no 'approved'", () => {
    for (const row of capture.haz_1003_rows) {
      const { unmount } = render(<ApprovalTaskCard task={approvalPayloadFor(row)} />);
      expect(verbs(), row.task_id).toEqual(["accepted", "rejected", "returned_for_rework"]);
      expect(verbs(), row.task_id).not.toContain("approved");
      expect(document.querySelectorAll("[data-verb]"), row.task_id).toHaveLength(3);
      unmount();
    }
  });

  it("BOTH rows: accepted and rejected are blocked without a reason, returned_for_rework is not", () => {
    for (const row of capture.haz_1003_rows) {
      actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
      actOnHumanTask.mockClear();
      const { unmount } = render(<ApprovalTaskCard task={approvalPayloadFor(row)} />);
      fireEvent.click(document.querySelector('[data-verb="accepted"]')!);
      expect(actOnHumanTask, row.task_id).not.toHaveBeenCalled();
      fireEvent.click(document.querySelector('[data-verb="rejected"]')!);
      expect(actOnHumanTask, row.task_id).not.toHaveBeenCalled();
      fireEvent.click(document.querySelector('[data-verb="returned_for_rework"]')!);
      expect(actOnHumanTask, row.task_id).toHaveBeenCalledWith(row.task_id, "returned_for_rework", "");
      unmount();
    }
  });

  it("the card draws no badge at all — ACCEPT-M is never rendered by this component", () => {
    // Checked, not asserted against a selector that does not exist: no `badge` token anywhere
    // in ApprovalTaskCard.tsx. If the card ever starts drawing badges, this fails and says so.
    const src = readFileSync(join(__dirname, "ApprovalTaskCard.tsx"), "utf8");
    expect(src).not.toMatch(/badge/i);
  });

  it("BOTH rows: nothing fabricated — payload is {} and both payload-drawn sections are absent", () => {
    for (const row of capture.haz_1003_rows) {
      expect(row.payload, row.task_id).toEqual({});
      const { unmount } = render(<ApprovalTaskCard task={approvalPayloadFor(row)} />);
      expect(document.querySelector("[data-task-suggestion]"), row.task_id).toBeNull();
      expect(document.querySelector("[data-task-evidence]"), row.task_id).toBeNull();
      unmount();
    }
  });

  it("the duplicate is the PRODUCER's: two distinct task_ids, both naming HAZ-1003; cortex renders both, no dedupe", () => {
    const [a, b] = capture.haz_1003_rows;
    expect(a.task_id).not.toBe(b.task_id);
    expect(a.subject_ref).toBe("HAZ-1003");
    expect(b.subject_ref).toBe("HAZ-1003");
    expect(capture.note).toContain("stranded from the retired SafetyAcceptance path");
    // Both rows render independently (proven by the per-row cases above, each keyed on its own
    // task_id). Cortex has no de-duplication by subject_ref, and this capture is the reason it
    // must not grow one unasked: the duplicate is the PRODUCER's bug, not a rendering defect.
  });
});

/**
 * THE REFUSAL CARRIES THE MENU.
 *
 * `/act` answers a wrong verb with 422 and a body naming the verbs the species really takes,
 * in the declaration's order — `list(...)` and never `sorted(...)` on that side too. The shape
 * is captured from `gateway.py` in the serving pod:
 *
 *   422 {"detail": {"error": "invalid_decision_for_kind", "kind": ..., "allowed": [...],
 *                   "message": ...}}
 *
 * A toast reading "Action failed" threw that list away and left the reader guessing at exactly
 * the thing the server had just told them.
 *
 * ── A CORRECTION PATH, NOT A DISCOVERY PATH ───────────────────────────────────────────────
 *
 * The declaration is how the card learns its verbs. Probing to find them would mean posting
 * decisions nobody made on a surface that archives them, which is why this fires only when the
 * card's copy and the server disagree — a stale bundle, a declaration that moved under a
 * long-lived tab. The disagreement is itself the fact worth rendering.
 *
 * ── WHAT THIS SEAL CANNOT DISTINGUISH ─────────────────────────────────────────────────────
 *
 * It cannot tell a stale bundle from a declaration that changed mid-session — both produce the
 * same 422 and the same correction, and the repair for both is the same press. It also cannot
 * assert that nothing was written: it checks the card says so, and the claim that no record was
 * archived is the gateway's, made before any write.
 */
describe("a refused decision offers what the server accepts", () => {
  const refusal = (allowed: string[], message = "approved is not valid for this kind") =>
    Object.assign(new Error("Request failed with status code 422"), {
      response: {
        status: 422,
        data: {
          detail: {
            error: "invalid_decision_for_kind",
            kind: "risk_acceptance_high",
            allowed,
            message,
          },
        },
      },
    });

  it("ADOPTS the allowed verbs, in the order the server sent them", () => {
    actOnHumanTask.mockRejectedValue(
      refusal(["accepted", "rejected", "returned_for_rework"]),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    // The card offered the seed pair; the server says otherwise.
    expect(verbs()).toEqual(["approved", "rejected"]);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() =>
      expect(verbs()).toEqual(["accepted", "rejected", "returned_for_rework"]),
    );
  });

  it("keeps the SERVER's order, even when it is not sorted", () => {
    // Asserted on an order that is not alphabetical, so a sort cannot pass. Re-sorting here
    // reproduces one surface out the defect the ordering fix was cut to close.
    actOnHumanTask.mockRejectedValue(refusal(["returned_for_rework", "accepted", "rejected"]));
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() =>
      expect(verbs()).toEqual(["returned_for_rework", "accepted", "rejected"]),
    );
  });

  it("SAYS the buttons changed, and that nothing was recorded", () => {
    // A menu that silently rearranged itself after a press is worse than the refusal it is
    // reporting: the reader would not know whether their decision landed, and the next press
    // would be made blind.
    actOnHumanTask.mockRejectedValue(refusal(["accepted"]));
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => {
      const note = document.querySelector("[data-decision-corrected]")!;
      expect(note).not.toBeNull();
      expect(note.textContent).toMatch(/nothing was recorded/i);
      expect(note.textContent).toContain("approved is not valid for this kind");
    });
  });

  it("does NOT mark the task done — the decision did not land", () => {
    actOnHumanTask.mockRejectedValue(refusal(["accepted"]));
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => expect(document.querySelector("[data-decision-corrected]")).not.toBeNull())
      .then(() => {
        expect(markTaskResolvedByTaskId).not.toHaveBeenCalled();
        expect(verbs().length).toBeGreaterThan(0);
      });
  });

  it("falls back to a TOAST for a refusal that names no verbs", () => {
    // 403 and 404 are not menu problems and must not be rendered as one — a card that showed
    // "these are the decisions this task accepts" with an empty list would be inventing a menu
    // out of an authorization failure.
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("403"), { response: { status: 403, data: {} } }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => expect(toast.error).toHaveBeenCalled()).then(() => {
      expect(document.querySelector("[data-decision-corrected]")).toBeNull();
      expect(verbs()).toEqual(["approved", "rejected"]);
    });
  });

  it("ignores a 422 whose allowed list is empty or junk", () => {
    // An empty correction would blank the card's buttons and leave no way to act at all —
    // strictly worse than the toast it replaced.
    actOnHumanTask.mockRejectedValue(refusal([]));
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => expect(toast.error).toHaveBeenCalled()).then(() => {
      expect(verbs()).toEqual(["approved", "rejected"]);
    });
  });


  it("keys on the ERROR CODE, not on the presence of an allowed list", () => {
    // CONSTRUCTED, because no live response is non-degenerate here: the 403 branch returns
    // `not_authorized_to_act` with no `allowed`, so a check that merely looked for the FIELD
    // would pass against every real payload today and be wrong the first time another refusal
    // shape carries one. Same reason the parity seal needs a constructed control — the found
    // examples cannot tell the two implementations apart.
    //
    // The settled-task 409 is the realistic candidate: a teammate already resolved it, and a
    // future body naming that species' verbs would be reported here as "your decision was
    // refused, pick another" when the truth is that the task is gone.
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("409"), {
        response: {
          status: 409,
          data: { detail: { error: "already_resolved", allowed: ["accepted", "rejected"] } },
        },
      }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => expect(toast.error).toHaveBeenCalled()).then(() => {
      expect(document.querySelector("[data-decision-corrected]")).toBeNull();
      expect(verbs()).toEqual(["approved", "rejected"]);
    });
  });

  it("says NOTHING on a success — the control", () => {
    // Without this, a card that always drew the correction would satisfy every assertion above.
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    return waitFor(() => expect(markTaskResolvedByTaskId).toHaveBeenCalled()).then(() => {
      expect(document.querySelector("[data-decision-corrected]")).toBeNull();
    });
  });
});

/**
 * HAZ-1003: THE AUDIENCE SAID ONE SPECIES, THE TASK SAID ANOTHER.
 *
 * The row as seen on screen 2026-10-01 (to be replaced by Lane 1's capture): `kind:
 * "workflow_ack"` (a worker bug; Lane 1's fix rides roll #12), `audience:
 * "risk_acceptance_medium:SUSTAINMENT"`, `subject_ref: "HAZ-1003"`. Deciding it would record a
 * `workflow_ack` decision on what the audience says is a `risk_acceptance_medium` question.
 *
 * The prefix before `audience`'s first `:` is a task-kind name ONLY for this one producer
 * (`<task_kind>:<compartment>` for risk acceptance). `access_grant:<domain>` (access_request) and
 * `promotion:<X>` (document_promotion, in the ingest mock) use the identical `prefix:` shape with
 * a prefix that is NOT a kind, so this can only be a claim when the served menu confirms the
 * prefix really is a declared kind — which is why it goes false for everything while the menu is
 * unloaded, not true by default.
 */
describe("the audience and the kind contradict each other", () => {
  afterEach(() => {
    useTaskKindStore.setState({ status: "idle", byKind: {} });
  });

  const declareKind = (kind: string) =>
    readTaskDeclaration({
      kind,
      declared: true,
      archetype: "APPROVAL_TASK",
      badge: "X",
      title: "X",
      accepts: ["approved", "rejected"],
      reason_required: [],
    })!;

  const loadMenu = (...kinds: string[]) => {
    const byKind: Record<string, ReturnType<typeof declareKind>> = {};
    for (const k of kinds) byKind[k] = declareKind(k);
    useTaskKindStore.setState({ status: "loaded", byKind });
  };

  const hazRow = (over: Partial<ApprovalTaskPayload> = {}) =>
    task("workflow_ack", {
      audience: "risk_acceptance_medium:SUSTAINMENT",
      subject_ref: "HAZ-1003",
      ...over,
    });

  it("the HAZ-1003 shape draws the contradiction and offers no verb buttons", () => {
    loadMenu("workflow_ack", "risk_acceptance_medium");
    render(<ApprovalTaskCard task={hazRow()} />);
    expect(document.querySelector("[data-kind-contradiction]")).not.toBeNull();
    expect(document.querySelectorAll("[data-verb]")).toHaveLength(0);
  });

  it("near side: no contradiction when the task's own kind matches the audience prefix", () => {
    loadMenu("workflow_ack", "risk_acceptance_medium");
    render(<ApprovalTaskCard task={hazRow({ kind: "risk_acceptance_medium" })} />);
    expect(document.querySelector("[data-kind-contradiction]")).toBeNull();
    expect(document.querySelectorAll("[data-verb]").length).toBeGreaterThan(0);
  });

  it("near side: a prefix that is not a declared kind makes no claim — access_grant", () => {
    loadMenu("access_request");
    render(<ApprovalTaskCard task={task("access_request", { audience: "access_grant:finance" })} />);
    expect(document.querySelector("[data-kind-contradiction]")).toBeNull();
  });

  it("near side: an unloaded menu makes no claim, even for the HAZ-1003 shape", () => {
    render(<ApprovalTaskCard task={hazRow()} />);
    expect(document.querySelector("[data-kind-contradiction]")).toBeNull();
  });

  it("near side: an audience with no colon makes no claim", () => {
    loadMenu("workflow_ack");
    render(<ApprovalTaskCard task={task("workflow_ack", { audience: "stewards" })} />);
    expect(document.querySelector("[data-kind-contradiction]")).toBeNull();
  });
});

/**
 * HONEST ACT OUTCOMES.
 *
 * A 200 from `/act` is not the claim "the workflow moved on" — `workflow_resumed` carries that,
 * separately, and can come back `false` or absent. Showing the bare verb either way would archive
 * -adjacent text asserting a resume the gateway itself did not make.
 */
describe("honest act outcomes", () => {
  const ACCEPT = {
    kind: "risk_acceptance_medium",
    declared: true,
    archetype: "APPROVAL_TASK",
    badge: "ACCEPT-M",
    title: "Medium risk acceptance",
    accepts: ["accepted", "rejected"],
    reason_required: [],
  };

  it("workflow_resumed: true shows the verb", async () => {
    actOnHumanTask.mockResolvedValue({ workflow_resumed: true });
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_medium"), declaration: ACCEPT }} />);
    fireEvent.click(document.querySelector('[data-verb="accepted"]')!);
    await waitFor(() => {
      const outcome = document.querySelector('[data-act-outcome="resumed"]');
      expect(outcome).not.toBeNull();
      expect(outcome!.textContent).toBe("Accepted");
    });
  });

  it("workflow_resumed: false shows Recorded, NOT a bare Accepted", async () => {
    actOnHumanTask.mockResolvedValue({ workflow_resumed: false });
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_medium"), declaration: ACCEPT }} />);
    fireEvent.click(document.querySelector('[data-verb="accepted"]')!);
    await waitFor(() => {
      const outcome = document.querySelector('[data-act-outcome="recorded"]');
      expect(outcome).not.toBeNull();
      expect(outcome!.textContent).not.toBe("Accepted");
      expect(outcome!.textContent).toMatch(/Recorded/);
    });
  });

  it("a 422 reason_required refusal is drawn inline — buttons and reason stay", async () => {
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("Request failed with status code 422"), {
        response: {
          status: 422,
          data: { detail: { error: "reason_required", message: "accepted requires a reason" } },
        },
      }),
    );
    render(<ApprovalTaskCard task={{ ...task("risk_acceptance_medium"), declaration: ACCEPT }} />);
    fireEvent.click(document.querySelector('[data-verb="accepted"]')!);
    await waitFor(() => {
      const refusal = document.querySelector("[data-act-refusal]");
      expect(refusal).not.toBeNull();
      expect(refusal!.textContent).toContain("accepted requires a reason");
    });
    expect(document.querySelectorAll("[data-verb]").length).toBeGreaterThan(0);
  });
});

/**
 * ROLL #12's `/act` REFUSALS — invincible-agent `src/iagent/gateway.py`, about lines 3157–3230
 * at origin/master `f0eb7729`. A failed resume no longer answers 200 with
 * `workflow_resumed:false`; it answers with an error and the row stays pending. These fixtures
 * are SHAPED FROM gateway.py AT f0eb7729 — NOT a capture.
 */
describe("roll #12's resume refusals", () => {
  it("502 workflow_resume_failed is drawn inline, with its code, and the buttons stay", async () => {
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("Request failed with status code 502"), {
        response: {
          status: 502,
          data: {
            detail: {
              error: "workflow_resume_failed",
              task_id: "t1",
              workflow_id: "wf-1",
              workflow_service: "BPMNWorkflowRunner",
              status_code: 500,
              reason: null,
              message:
                "the workflow did not confirm the resume; the task stays pending rather than " +
                "being resolved against a definition that is still suspended",
            },
          },
        },
      }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    await waitFor(() => {
      const refusal = document.querySelector("[data-act-refusal]");
      expect(refusal).not.toBeNull();
      expect(refusal!.textContent).toContain("did not confirm the resume");
      expect(refusal!.textContent).toContain("workflow_resume_failed");
    });
    expect(document.querySelectorAll("[data-verb]").length).toBeGreaterThan(0);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("409 task_unresumable is drawn inline, with its code, and the buttons stay", async () => {
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("Request failed with status code 409"), {
        response: {
          status: 409,
          data: {
            detail: {
              error: "task_unresumable",
              task_id: "t1",
              workflow_id: "wf-1",
              workflow_service: "some_other_service",
              message:
                "workflow_service 'some_other_service' is not a resumable Restate service; " +
                "the task stays pending rather than being resolved against it",
            },
          },
        },
      }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    await waitFor(() => {
      const refusal = document.querySelector("[data-act-refusal]");
      expect(refusal).not.toBeNull();
      expect(refusal!.textContent).toContain("not a resumable Restate service");
      expect(refusal!.textContent).toContain("task_unresumable");
    });
    expect(document.querySelectorAll("[data-verb]").length).toBeGreaterThan(0);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("409 task_already_resolved marks the row resolved and toasts who actually acted", async () => {
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("Request failed with status code 409"), {
        response: {
          status: 409,
          data: {
            detail: {
              error: "task_already_resolved",
              task_id: "t1",
              status: "resolved",
              decision: "rejected",
              acted_by: "bob@example.com",
              acted_at: "2026-10-01T00:00:00Z",
              message: "This task was already resolved by a member of its audience.",
            },
          },
        },
      }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    // The row settles as what LANDED (the 409's decision), not the verb pressed: 2026-12-01 fix 2.
    await waitFor(() => expect(markTaskResolvedByTaskId).toHaveBeenCalledWith("t1", "rejected"));
    expect(toast.error).toHaveBeenCalled();
    const [message] = vi.mocked(toast.error).mock.calls[0];
    expect(message).toContain("already resolved");
    expect(message).toContain("bob@example.com");
    // NOT the person's own verb ("approved" was pressed; "rejected" is what actually landed).
    expect(message).toContain("rejected");
  });

  it("422 invalid_decision_for_kind (the blank-reason shape) draws through the corrected menu", async () => {
    actOnHumanTask.mockRejectedValue(
      Object.assign(new Error("Request failed with status code 422"), {
        response: {
          status: 422,
          data: {
            detail: {
              error: "invalid_decision_for_kind",
              kind: "risk_acceptance_high",
              allowed: ["accepted", "rejected", "returned_for_rework"],
              message: "accepted requires a reason",
            },
          },
        },
      }),
    );
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
    await waitFor(() => {
      const note = document.querySelector("[data-decision-corrected]");
      expect(note).not.toBeNull();
      expect(note!.textContent).toContain("accepted requires a reason");
    });
    expect(verbs()).toEqual(["accepted", "rejected", "returned_for_rework"]);
  });
});

/**
 * CORTEX-PROPOSED — Section 5. `payload.suggestion` / `payload.evidence` are two FIXED, generic
 * shapes this card draws regardless of kind; see `ApprovalTaskCard.tsx`'s own doc comments on
 * `readSuggestionEntries`/`readEvidenceItems`. Computed independent of `contradiction` /
 * `declared` / `done`, so these assert against the undeclared-kind branch (the simplest state to
 * reach) rather than threading through a declaration fixture unrelated to what is under test.
 */
describe("ApprovalTaskCard — generic suggestion/evidence sections (CORTEX-PROPOSED)", () => {
  it("no payload draws neither section", () => {
    render(<ApprovalTaskCard task={task("undeclared_kind")} />);
    expect(document.querySelector("[data-task-suggestion]")).toBeNull();
    expect(document.querySelector("[data-task-evidence]")).toBeNull();
  });

  it("payload with no suggestion/evidence keys draws neither section", () => {
    render(<ApprovalTaskCard task={task("undeclared_kind", { payload: { ingest_id: "sha256:abc" } })} />);
    expect(document.querySelector("[data-task-suggestion]")).toBeNull();
    expect(document.querySelector("[data-task-evidence]")).toBeNull();
  });

  it("a flat suggestion object draws data-task-suggestion with each key/value pair, in key order", () => {
    render(
      <ApprovalTaskCard
        task={task("undeclared_kind", {
          payload: { suggestion: { document_type: "work instruction", confidence: 0.82, flagged: false } },
        })}
      />,
    );
    const section = document.querySelector("[data-task-suggestion]");
    expect(section).not.toBeNull();
    expect(section!.hasAttribute("data-task-suggestion-skipped")).toBe(false);
    const text = section!.textContent ?? "";
    const iDocType = text.indexOf("document_type");
    const iConfidence = text.indexOf("confidence");
    const iFlagged = text.indexOf("flagged");
    expect(iDocType).toBeGreaterThanOrEqual(0);
    expect(iConfidence).toBeGreaterThan(iDocType);
    expect(iFlagged).toBeGreaterThan(iConfidence);
    expect(text).toContain("work instruction");
    expect(text).toContain("0.82");
    expect(text).toContain("false");
  });

  it("a non-scalar suggestion value is skipped from entries and COUNTED in data-task-suggestion-skipped", () => {
    render(
      <ApprovalTaskCard
        task={task("undeclared_kind", {
          payload: {
            suggestion: {
              document_type: "work instruction",
              nested: { a: 1 },
              list: [1, 2],
            },
          },
        })}
      />,
    );
    const section = document.querySelector("[data-task-suggestion]");
    expect(section!.getAttribute("data-task-suggestion-skipped")).toBe("2");
    expect(section!.textContent).not.toContain("nested");
    expect(section!.textContent).not.toContain("list");
  });

  it("an empty object under payload.suggestion still draws the section with no entries and no skipped attribute", () => {
    render(<ApprovalTaskCard task={task("undeclared_kind", { payload: { suggestion: {} } })} />);
    const section = document.querySelector("[data-task-suggestion]");
    expect(section).not.toBeNull();
    expect(section!.hasAttribute("data-task-suggestion-skipped")).toBe(false);
  });

  it("a non-empty evidence array draws data-task-evidence with one data-task-evidence-item per entry", () => {
    render(
      <ApprovalTaskCard
        task={task("undeclared_kind", {
          payload: {
            evidence: [
              { source: "registry:line-4", excerpt: "owner recorded as Line 4" },
              { source: "directory:engineering" },
            ],
          },
        })}
      />,
    );
    const items = document.querySelectorAll("[data-task-evidence-item]");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("registry:line-4");
    expect(items[0].textContent).toContain("owner recorded as Line 4");
    expect(items[1].textContent).toContain("directory:engineering");
  });

  it("an empty evidence array draws neither section", () => {
    render(<ApprovalTaskCard task={task("undeclared_kind", { payload: { evidence: [] } })} />);
    expect(document.querySelector("[data-task-evidence]")).toBeNull();
  });

  it("names no species-specific vocabulary in its own source — not even in a comment", () => {
    // RAW source, comments INCLUDED — see `workflow-case/fixtures.test.tsx`'s identical guard;
    // stripping comments first would make a word leaked into one invisible to this check.
    const src = readFileSync(join(__dirname, "ApprovalTaskCard.tsx"), "utf8");
    const FORBIDDEN = /origin|steward|program|title block/i;
    const matches = [...src.matchAll(new RegExp(FORBIDDEN.source, "gi"))].map((m) => m[0]);
    expect(matches, `ApprovalTaskCard.tsx contains forbidden word(s): ${JSON.stringify(matches)}`).toEqual([]);
  });
});

describe("a policy refusal on /act (the declared envelope)", () => {
  const press = () => {
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    fireEvent.click(document.querySelector('[data-verb="approved"]')!);
  };
  const err = (status: number, detail: unknown) =>
    Object.assign(new Error(String(status)), { response: { status, data: { detail } } });
  const ENVELOPE = {
    error: "policy_refused",
    message: "You are not a member of this program.",
    refusal: {
      policy_id: "program_members",
      missing_binding: "member(NP-MERIDIAN)",
      grantable_by: "program owner; ask in #meridian",
      candidates: ["alice"],
    },
  };

  beforeEach(() => {
    vi.mocked(toast.error).mockReset();
  });

  it("a 403 WITH an envelope draws the notice inline and does not toast", async () => {
    actOnHumanTask.mockRejectedValue(err(403, ENVELOPE));
    press();
    await waitFor(() => expect(document.querySelector('[data-policy-refusal="program_members"]')).not.toBeNull());
    expect(document.querySelector("[data-act-refusal]")?.textContent).toContain("You are not a member of this program.");
    expect(toast.error).not.toHaveBeenCalled();
  });
  it("a 403 WITHOUT one keeps the old toast text exactly", async () => {
    actOnHumanTask.mockRejectedValue(err(403, { error: "not_authorized_to_act" }));
    press();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not authorized to act on this task"));
    expect(document.querySelector("[data-policy-refusal]")).toBeNull();
    expect(document.querySelector("[data-act-refusal]")).toBeNull();
  });
  it("a 403 structural refusal (#303) draws the server's message inline, not ours", async () => {
    // The code is read from the generated enum, so this arm fails if the producer drops it from the schema.
    const code = StructuralRefusalDetail_error[0];
    actOnHumanTask.mockRejectedValue(err(403, { error: code, message: "Served text, verbatim.", authz_id: "alice", task_id: "t" }));
    press();
    await waitFor(() => expect(document.querySelector("[data-act-refusal]")?.textContent).toContain("Served text, verbatim."));
    expect(toast.error).not.toHaveBeenCalled();
  });
  it("a 403 whose code is not a structural one keeps the toast even with a message", async () => {
    actOnHumanTask.mockRejectedValue(err(403, { error: "not_authorized_to_act", message: "Served text, verbatim." }));
    press();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not authorized to act on this task"));
    expect(document.querySelector("[data-act-refusal]")).toBeNull();
  });
  it("a 403 with a PARTIAL envelope also keeps the toast", async () => {
    actOnHumanTask.mockRejectedValue(err(403, { ...ENVELOPE, refusal: { ...ENVELOPE.refusal, grantable_by: "" } }));
    press();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not authorized to act on this task"));
    expect(document.querySelector("[data-policy-refusal]")).toBeNull();
  });
  it("the 409 message arm is unchanged (no envelope, no notice)", async () => {
    actOnHumanTask.mockRejectedValue(err(409, { error: "task_unresumable", message: "The workflow cannot resume." }));
    press();
    await waitFor(() => expect(document.querySelector("[data-act-refusal]")).not.toBeNull());
    expect(document.querySelector("[data-act-refusal]")?.textContent).toContain("The workflow cannot resume.");
    expect(document.querySelector("[data-policy-refusal]")).toBeNull();
  });
  it("the 422 message arm is unchanged", async () => {
    actOnHumanTask.mockRejectedValue(err(422, { error: "reason_too_short", message: "Say more." }));
    press();
    await waitFor(() => expect(document.querySelector("[data-act-refusal]")?.textContent).toContain("Say more."));
    expect(document.querySelector("[data-policy-refusal]")).toBeNull();
  });
});

describe("the document card is chosen from the served review-shape list", () => {
  const DOC_DECL = {
    kind: "document_promotion",
    declared: true,
    archetype: "APPROVAL_TASK",
    badge: "",
    title: "",
    accepts: ["promoted", "rejected"],
    reason_required: ["rejected"],
  };
  const docTask = (payload: Record<string, unknown> = fixtureDocumentReviewPayload()) =>
    task("document_promotion", { declaration: DOC_DECL, payload, title: "Review the work instruction" });
  const q = (sel: string) => document.querySelector(sel);
  const served = (rows: unknown[]) => fetchReviewShapes.mockResolvedValue(rows);

  it("a served document row draws the section card", async () => {
    served(REVIEW_SHAPES_FIXTURE.map((r) => ({ ...r })));
    render(<ApprovalTaskCard task={docTask()} />);
    await waitFor(() => expect(q("[data-document-review]")).not.toBeNull());
    expect(q("[data-document-card-refused]")).toBeNull();
    expect(q("[data-document-card-loading]")).toBeNull();
  });

  it("while the fetch is pending: the loading line, no card, no acting button", () => {
    fetchReviewShapes.mockReturnValue(new Promise(() => {}));
    render(<ApprovalTaskCard task={docTask()} />);
    expect(q("[data-document-card-loading]")!.textContent).toBe("Waiting for the review shapes, which say whether this card applies.");
    expect(q("[data-document-review]")).toBeNull();
    expect(document.querySelectorAll("button")).toHaveLength(0);
    expect(q("[data-verb]")).toBeNull();
    expect(q("[data-submit-decision]")).toBeNull();
  });

  it("a list without document: the refusal names it and the generic card draws", async () => {
    served(REVIEW_SHAPES_FIXTURE.filter((r) => r.review_shape !== "document").map((r) => ({ ...r })));
    render(<ApprovalTaskCard task={docTask()} />);
    await waitFor(() => expect(q("[data-document-card-refused]")).not.toBeNull());
    expect(q("[data-document-card-refused]")!.textContent).toContain('"document"');
    expect(q("[data-document-review]")).toBeNull();
    expect(q("[data-verb]")).not.toBeNull();
  });

  it("a failed fetch: the refusal carries the why and the generic card draws", async () => {
    fetchReviewShapes.mockRejectedValue({ response: { status: 503 } });
    render(<ApprovalTaskCard task={docTask()} />);
    await waitFor(() => expect(q("[data-document-card-refused]")).not.toBeNull());
    expect(q("[data-document-card-refused]")!.textContent).toBe("The section review card is not drawn: The review shapes could not be loaded (503).");
    expect(q("[data-document-review]")).toBeNull();
    expect(q("[data-verb]")).not.toBeNull();
  });

  it("a 401 on the shapes fetch: the refusal is the sign-in sentence alone, never a status", async () => {
    fetchReviewShapes.mockRejectedValue(new SignInRequiredError(401));
    render(<ApprovalTaskCard task={docTask()} />);
    await waitFor(() => expect(q("[data-document-card-refused]")).not.toBeNull());
    expect(q("[data-document-card-refused]")!.textContent).toBe(SIGN_IN_LINE);
    expect(q("[data-document-card-refused]")!.hasAttribute("data-signin")).toBe(true);
  });

  it("a document payload that also names ingest_id, with no row, falls to the promotion card", async () => {
    served([]);
    const sha = `sha256:${"5b15f205".padEnd(64, "a")}`;
    const payload = { ...fixturePromotionPayload(sha), ...fixtureDocumentReviewPayload(), domain: "SUSTAINMENT" };
    render(<ApprovalTaskCard task={docTask(payload)} />);
    await waitFor(() => expect(q("[data-document-card-refused]")).not.toBeNull());
    expect(q("[data-promotion-review]")).not.toBeNull();
    expect(q("[data-document-review]")).toBeNull();
  });

  it("a non-document task never fetches the review shapes", () => {
    // A mock returning a promise, so a stray fetch reaches the assertion below instead of throwing on `.then` at render.
    fetchReviewShapes.mockReturnValue(new Promise(() => {}));
    render(<ApprovalTaskCard task={task("workflow_ack")} />);
    expect(fetchReviewShapes).not.toHaveBeenCalled();
  });
});

// These arms close the reviewer's V6 (approval suggestion) survivor: the suggestion entries go through
// `visibleKeys`, so a diagnostic key is drawn only with the `debugTrace` flag on.
describe.each([
  ["execution_trace", "TRACE-MARK-7f3a"],
  ["reasoning", "REASONING-MARK-5d1b"],
] as const)("ApprovalTaskCard suggestion carries no %s outside the debug view", (key, mark) => {
  const value = `Step 1: ran the graph query. Step 2: formatted the rows. ${mark}`;
  const drawSuggestion = () => {
    cleanup();
    render(<ApprovalTaskCard task={task("undeclared_kind", { payload: { suggestion: { amount: 1200, [key]: value } } })} />);
    return document.querySelector("[data-task-suggestion]");
  };
  afterEach(() => window.localStorage.removeItem("cortex.debugTrace"));

  it("flag off: the suggestion draws its sibling entry, not the field", () => {
    expect(window.localStorage.getItem("cortex.debugTrace")).toBeNull();
    const section = drawSuggestion();
    expect(section).not.toBeNull();
    expect(section!.textContent).toContain("1200");
    expect(section!.textContent).not.toContain(mark);
  });

  it("flag on: the same suggestion draws the field", () => {
    window.localStorage.setItem("cortex.debugTrace", "1");
    const section = drawSuggestion();
    expect(section!.textContent).toContain("1200");
    expect(section!.textContent).toContain(mark);
  });
});

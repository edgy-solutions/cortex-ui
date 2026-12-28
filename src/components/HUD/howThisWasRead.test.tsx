/**
 * "HOW THIS WAS READ" — the read-only panel (architect ruling 2026-12-04).
 *
 * The 0.4.96 stored answers (perf's captures, reduced) seal part one: the sources, the string
 * slot_resolution and the fallback. `built_refused` is HAND-BUILT by perf and labelled so. Part
 * two (`settings`) was COMPOSED from #669's test text until the 0.4.98 stored answers, the first
 * served `settings` block; those now seal it as served. A composed fixture carries my idea of
 * the shape, so each composed arm was mutated to prove it can fail (see the step report).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { HowThisWasRead } from "./HowThisWasRead";
import { InterpretationStrip } from "@/components/AgenticCanvas/InterpretationStrip";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useInterviewStore } from "@/store/useInterviewStore";
import { readAnswersPage, readAnswerBody, summaryToArtifact } from "@/lib/answersWire";
import { SLOT_SOURCE_WORDS } from "@/lib/slotSourceWords";
import type { Artifact } from "@/api/types";
import type { RouteDecision } from "@/api/generated/bff";

const baseRouting = (over: Partial<RouteDecision> = {}): RouteDecision =>
  ({
    about: { label: "Program", uri: "http://x/fin#Program", confidence: 0.95 },
    action: {
      label: "fin Burn Rate",
      iri: "mesh:finBurnRate",
      confidence: 0.86,
      classify_called: true,
      candidate_count: 3,
    },
    handled_by: { engine_name: "engine-fin", provider: "engine-fin", endpoint_url: "http://e/x" },
    ...over,
  }) as RouteDecision;

function seed(routing: RouteDecision, resolved_intent?: Record<string, unknown>): Artifact {
  const a = { id: "a1", routing, resolved_intent } as unknown as Artifact;
  useCanvasStore.setState({ artifacts: [a], currentArtifactId: "a1" });
  return a;
}

const slots = (c: ParentNode) =>
  Array.from(c.querySelectorAll("[data-slot]")).map((e) => e.getAttribute("data-slot"));
const row = (c: ParentNode, slot: string) => c.querySelector(`[data-slot="${slot}"]`) as HTMLElement;

beforeEach(() => {
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null });
  useInterviewStore.setState({ groundingDisplayMode: "plain", isProcessing: false });
});
afterEach(cleanup);

describe("How this was read: the real capture", () => {
  it("Subject and Action rows show the captured labels verbatim", () => {
    const cap = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirname, "../../../fixtures/captures/2026-09-19-payload-finance-burn-rate.json"),
        "utf8",
      ),
    );
    const ev = cap.raw_events.find((e: { event?: string }) => e.event === "route_decision");
    expect(ev, "the capture carries a route_decision event").toBeTruthy();
    const routing = ev.data as RouteDecision;
    expect(routing.about.label).toBeTruthy();
    expect(routing.action.label).toBeTruthy();
    seed(routing);
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("How this was read");
    expect(c.textContent).toContain(routing.about.label);
    expect(c.textContent).toContain(routing.action.label);
    expect(c.textContent).not.toContain("none fitted");
  });
});

describe("How this was read: settings", () => {
  it("composed (a): the four known sources read in their words", () => {
    seed(baseRouting(), {
      accepted_slots: { p: 1, q: 2, r: 3, s: 4 },
      bound_slot_sources: {
        p: { value: 1, source: "picked" },
        q: { value: 2, source: "spoken" },
        r: { value: 3, source: "filled" },
        s: { value: 4, source: "supplied" },
      },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "p").textContent).toContain("you picked it");
    expect(row(c, "q").textContent).toContain("you answered when asked");
    expect(row(c, "r").textContent).toContain("read from your question");
    expect(row(c, "s").textContent).toContain("sent with the request");
  });

  it("composed (b): unknown sources are drawn verbatim and the attribute carries the raw string", () => {
    seed(baseRouting(), {
      accepted_slots: { d: "x", z: "y" },
      bound_slot_sources: { d: { source: "canvas" }, z: { source: "zz-new-source" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "d").getAttribute("data-slot-source")).toBe("canvas");
    expect(row(c, "z").getAttribute("data-slot-source")).toBe("zz-new-source");
    expect(row(c, "d").querySelector("[data-slot-source-text]")!.textContent).toBe("canvas");
    expect(row(c, "z").querySelector("[data-slot-source-text]")!.textContent).toBe("zz-new-source");
  });

  it("composed (c): an accepted slot missing from bound_slot_sources reads 'source not recorded'", () => {
    seed(baseRouting(), {
      accepted_slots: { has: 1, lacks: 2 },
      bound_slot_sources: { has: { source: "picked" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "lacks").textContent).toContain("source not recorded");
    expect(row(c, "lacks").getAttribute("data-slot-source")).toBe("absent");
    expect(row(c, "has").textContent).not.toContain("source not recorded");
  });

  it("composed (d): slot_resolution as the string '{}' still draws rows from accepted_slots", () => {
    seed(baseRouting(), {
      slot_resolution: "{}",
      accepted_slots: { program_id: "meridian" },
      bound_slot_sources: { program_id: { value: "meridian", source: "picked" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(slots(c)).toEqual(["program_id"]);
    expect(row(c, "program_id").textContent).toContain("meridian");
    expect(row(c, "program_id").textContent).toContain("you picked it");
    expect(c.textContent).not.toContain("No settings recorded");
  });

  it("composed (e): a refused slot is marked refused with its reason verbatim", () => {
    seed(baseRouting(), {
      accepted_slots: { ok: 1 },
      refused_slots: [{ name: "bad", reason: "undeclared-zz", spoken: "mars" }],
      bound_slot_sources: { ok: { source: "picked" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    const bad = row(c, "bad");
    expect(bad.hasAttribute("data-slot-refused")).toBe(true);
    expect(bad.textContent).toContain("not used");
    expect(bad.querySelector("[data-refused-reason]")!.getAttribute("data-refused-reason")).toBe("undeclared-zz");
    expect(bad.textContent).toContain("undeclared-zz");
    expect(bad.textContent).not.toContain("you picked it");
    expect(row(c, "ok").hasAttribute("data-slot-refused")).toBe(false);
  });

  it("composed: no rows at all says 'No settings recorded for this answer.'", () => {
    seed(baseRouting(), {});
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("No settings recorded for this answer.");
    expect(slots(c)).toEqual([]);
  });

  it("composed (h): the strip and the panel show the same slot set for one artifact", () => {
    const a = seed(baseRouting(), {
      slot_resolution: { r1: { outcome: "exact", spoken: "m", instance_label: "M", instance_id: "m" } },
      accepted_slots: { r1: "m", a1: 1, a2: 2 },
      refused_slots: [{ name: "x1", reason: "undeclared" }],
    });
    const panel = render(<HowThisWasRead />);
    const panelSlots = slots(panel.container);
    const strip = render(<InterpretationStrip artifact={a} />);
    const stripSlots = slots(strip.container);
    expect(stripSlots.length).toBe(4);
    expect(panelSlots).toEqual(stripSlots);
  });
});

describe("How this was read: no verb fitted", () => {
  it("composed (f): fallback with no_verb_reason reads 'none fitted' and the reason verbatim", () => {
    const reason = "No verb on this subject fits 'burn rate' (zz-verbatim).";
    seed(
      baseRouting({
        fallback: true,
        fallback_reason: "no_verb_classified",
        action: { label: "", iri: "", confidence: 0, classify_called: false, candidate_count: 0 },
      } as unknown as Partial<RouteDecision>),
      { no_verb_reason: reason },
    );
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("none fitted");
    expect(c.querySelector("[data-no-verb-reason]")!.textContent).toBe(reason);
  });

  it("composed (f): with no no_verb_reason the presented fallback title is the reason", () => {
    seed(
      baseRouting({
        fallback: true,
        fallback_reason: "no_verb_classified",
        action: { label: "", iri: "", confidence: 0, classify_called: false, candidate_count: 0 },
      } as unknown as Partial<RouteDecision>),
    );
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("none fitted");
    expect(c.querySelector("[data-no-verb-reason]")!.textContent!.length).toBeGreaterThan(0);
  });
});

describe("How this was read: mode and state", () => {
  it("composed (g): simple mode draws no ConfidenceBar and no score; details mode draws them", () => {
    seed(baseRouting({ candidates: [{ uri: "http://x/fin#Program", label: "Program", score: 0.9 }, { uri: "http://x/fin#Other", label: "Other", score: 0.5 }] } as Partial<RouteDecision>));
    useInterviewStore.setState({ groundingDisplayMode: "plain" });
    const simple = render(<HowThisWasRead />);
    expect(simple.container.querySelector("[title^='Raw confidence']")).toBeNull();
    fireEvent.click(simple.getByText("Program"));
    fireEvent.click(simple.getByText("Considered"));
    expect(simple.container.textContent).not.toMatch(/recall|conf\b|\d\.\d\d/);
    cleanup();

    useInterviewStore.setState({ groundingDisplayMode: "detailed" });
    const detailed = render(<HowThisWasRead />);
    expect(detailed.container.querySelectorAll("[title^='Raw confidence']")).toHaveLength(2);
  });

  it("while a question runs with no answer selected: 'Shown when the answer arrives.'", () => {
    useInterviewStore.setState({ isProcessing: true });
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("Shown when the answer arrives.");
  });

  it("nothing selected and nothing running: an honest empty line", () => {
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("No answer selected");
    expect(c.textContent).not.toContain("Shown when the answer arrives.");
  });
});

describe("How this was read: resolved_intent.settings", () => {
  const P669 = () => ({
    settings: {
      program_id: { value: "P1", source: "picked", kind: "one", label: "Program", value_label: "Meridian", referent: "http://x#Program" },
      basis: { value: "period", source: "default", kind: "one", label: "Basis" },
    },
    accepted_slots: { program_id: "P1" },
    bound_slot_sources: { program_id: { value: "P1", source: "picked" } },
    slot_resolution: { program_id: { outcome: "bound", instance_id: "P1", instance_label: "Meridian" } },
  });

  it("from #669's test text, composed (i): labels, value label, sources, default row, no drill, same set as the strip", () => {
    const a = seed(baseRouting(), P669());
    const { container: c } = render(<HowThisWasRead />);
    const p = row(c, "program_id");
    expect(p.textContent).toContain("Program");
    expect(p.textContent).toContain("Meridian");
    expect(p.textContent).toContain("you picked it");
    expect(p.getAttribute("data-slot-source")).toBe("picked");
    const b = row(c, "basis");
    expect(b.textContent).toContain("Basis");
    expect(b.textContent).toContain("period");
    expect(b.textContent).toContain("default");
    expect(b.getAttribute("data-slot-source")).toBe("default");
    expect(b.hasAttribute("data-slot-refused")).toBe(false);
    expect(slots(c).sort()).toEqual(["basis", "program_id"]);
    expect(c.textContent).not.toContain("drill");
    const strip = render(<InterpretationStrip artifact={a} />);
    expect(slots(strip.container).sort()).toEqual(slots(c).sort());
  });

  it("from #669's test text, composed (j): a setting's empty source wins over bound_slot_sources", () => {
    seed(baseRouting(), {
      settings: { program_id: { value: "P1", source: "" } },
      accepted_slots: { program_id: "P1" },
      bound_slot_sources: { program_id: { source: "spoken" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "program_id").textContent).toContain("source not recorded");
    expect(row(c, "program_id").getAttribute("data-slot-source")).toBe("absent");
  });

  it("from #669's test text, composed (k): no label and no value_label draws the slot name and value", () => {
    seed(baseRouting(), { settings: { program_id: { value: "P1", source: "filled" } } });
    const { container: c } = render(<HowThisWasRead />);
    const spans = row(c, "program_id").querySelectorAll("span");
    expect(spans[0].textContent).toBe("program_id");
    expect(spans[1].textContent).toBe("P1");
  });

  it("from #669's test text, composed (l): no settings key reads as part one", () => {
    seed(baseRouting(), {
      accepted_slots: { p: 1 },
      bound_slot_sources: { p: { source: "picked" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(slots(c)).toEqual(["p"]);
    expect(row(c, "p").textContent).toContain("you picked it");
  });

  it("from #669's test text, composed (m): the setting's source beats bound_slot_sources", () => {
    seed(baseRouting(), {
      settings: { p: { value: 1, source: "picked" } },
      accepted_slots: { p: 1 },
      bound_slot_sources: { p: { source: "spoken" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "p").textContent).toContain("you picked it");
    expect(row(c, "p").textContent).not.toContain("you answered when asked");
  });

  it("from #669's test text, composed (n): value_label after the reader's own quoted words", () => {
    seed(baseRouting(), {
      settings: { period: { value: "FY26-Q3", source: "spoken", value_label: "FY26 Q3" } },
      accepted_slots: { period: "FY26-Q3" },
      slot_resolution: { period: { outcome: "exact", spoken: "Q3", value: "FY26-Q3" } },
    });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "period").textContent).toContain('"Q3" → FY26 Q3');
  });

  it("from #669's test text, composed (o): an unknown kind and extra key still draw value and source", () => {
    seed(baseRouting(), { settings: { p: { value: "V", source: "supplied", kind: "many", zz: 1 } } });
    const { container: c } = render(<HowThisWasRead />);
    expect(row(c, "p").textContent).toContain("V");
    expect(row(c, "p").textContent).toContain("sent with the request");
  });

  it("from #669's test text, composed (p): a slot in settings AND refused_slots is drawn not used, with its reason", () => {
    seed(baseRouting(), {
      settings: { x: { value: "V", source: "picked" } },
      refused_slots: [{ name: "x", reason: "undeclared-zz" }],
    });
    const { container: c } = render(<HowThisWasRead />);
    const x = row(c, "x");
    expect(x.hasAttribute("data-slot-refused")).toBe(true);
    expect(x.textContent).toContain("not used");
    expect(x.textContent).toContain("undeclared-zz");
    expect(x.textContent).not.toContain("you picked it");
  });
});

// ---- the 0.4.96 stored answers, opened through the app's own path ----
type Cap = {
  summary: { id: string; ts: number; status: string };
  body: { id: string; routing: RouteDecision; resolved_intent: Record<string, any> };
  BUILT?: string;
};
const caps = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../../../fixtures/captures/2026-12-04-answer-bodies-0496-how-read.json"),
    "utf8",
  ),
).cases as Record<"spoken" | "pick" | "fallback" | "built_refused", Cap>;

function openStored(c: Cap): Artifact {
  const page = readAnswersPage({ items: [c.summary], page: 1, size: 10, total: 1 });
  const a = summaryToArtifact(page!.items[0]);
  useCanvasStore.setState({ artifacts: [a], currentArtifactId: a.id });
  const body = readAnswerBody(c.body, a.id);
  expect(body, "readAnswerBody accepts the stored body").not.toBeNull();
  useCanvasStore.getState().applyAnswerBody(a.id, body!);
  return useCanvasStore.getState().artifacts.find((x) => x.id === a.id)!;
}
const sorted = (xs: (string | null)[]) => [...xs].sort();

describe("How this was read: stored answers on 0.4.96 (perf's captures, reduced)", () => {
  it("spoken: both slots read from the question, with the instance label and the spoken word", () => {
    const ri = caps.spoken.body.resolved_intent;
    const sources = ri.bound_slot_sources as Record<string, { source: string }>;
    expect(Object.values(sources).map((s) => s.source), "precondition: both filled").toEqual(["filled", "filled"]);
    const names = (sorted([
      ...Object.keys(ri.accepted_slots),
      ...(ri.refused_slots as { name: string }[]).map((r) => r.name),
    ]) as string[]);
    const a = openStored(caps.spoken);
    const { container: c } = render(<HowThisWasRead />);
    expect(sorted(slots(c))).toEqual(names);
    for (const n of names) {
      expect(row(c, n).getAttribute("data-slot-source")).toBe(sources[n].source);
      expect(row(c, n).textContent).toContain("read from your question");
    }
    const res = ri.slot_resolution.program_id;
    expect(row(c, "program_id").textContent).toContain(res.instance_label);
    expect(row(c, "program_id").textContent).toContain(`"${res.spoken}"`);
    expect(row(c, "level").textContent).toContain(ri.accepted_slots.level);
    expect(c.textContent).toContain(caps.spoken.body.routing.about.label);
    expect(c.textContent).toContain(caps.spoken.body.routing.action.label);
    expect(c.textContent).not.toContain("none fitted");
    const strip = render(<InterpretationStrip artifact={a} />);
    expect(sorted(slots(strip.container))).toEqual(names);
  });

  it("pick: a picked program_id with a string slot_resolution", () => {
    const ri = caps.pick.body.resolved_intent;
    expect(typeof ri.slot_resolution, "precondition: slot_resolution is a string").toBe("string");
    openStored(caps.pick);
    const { container: c } = render(<HowThisWasRead />);
    expect(slots(c)).toEqual(["program_id"]);
    expect(row(c, "program_id").getAttribute("data-slot-source")).toBe("picked");
    expect(row(c, "program_id").textContent).toContain("you picked it");
    expect(row(c, "program_id").textContent).toContain(ri.accepted_slots.program_id);
    expect(row(c, "program_id").hasAttribute("data-slot-refused")).toBe(false);
  });

  it("fallback: none fitted, the reason verbatim, no settings", () => {
    const ri = caps.fallback.body.resolved_intent;
    expect(ri.no_verb_reason).toBeTruthy();
    openStored(caps.fallback);
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("none fitted");
    expect(c.textContent).toContain(ri.no_verb_reason);
    expect(c.textContent).toContain("No settings recorded for this answer.");
    expect(c.querySelectorAll("[data-slot]").length).toBe(0);
  });

  it("built_refused (HAND-BUILT by perf, not captured): a refused program_id reads not used, with reason and spoken", () => {
    expect(caps.built_refused.BUILT, "precondition: labelled hand-built").toBeTruthy();
    const ref = caps.built_refused.body.resolved_intent.refused_slots[0];
    openStored(caps.built_refused);
    const { container: c } = render(<HowThisWasRead />);
    const r = row(c, "program_id");
    expect(r.hasAttribute("data-slot-refused")).toBe(true);
    expect(r.textContent).toContain("not used");
    expect(r.textContent).toContain(ref.reason);
    expect(r.textContent).toContain(ref.spoken);
    expect(r.textContent).not.toContain("you picked it");
    expect(slots(c)).toEqual(["program_id"]);
  });
});

// ---- the 0.4.98 stored answers: the first served `settings` block (perf's captures, reduced) ----
type Setting = { value: unknown; source: string; kind?: string; label?: string; value_label?: string };
const caps98 = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../../../fixtures/captures/2026-12-10-answer-bodies-0498-how-read.json"),
    "utf8",
  ),
).cases as Record<"spoken" | "fallback", Cap>;

describe("How this was read: stored answers on 0.4.98 (perf's captures, reduced)", () => {
  it("spoken: one row per served setting, each with its label, value, and source in the reader's words", () => {
    const ri = caps98.spoken.body.resolved_intent;
    const settings = ri.settings as Record<string, Setting>;
    const names = Object.keys(settings).sort();
    // The breaking inputs this capture carries, so the arms below are not decoration.
    const sources = Object.values(settings).map((s) => s.source);
    expect(sources, "precondition: a default and a question-filled setting").toEqual(
      expect.arrayContaining(["default", "filled"]),
    );
    expect(
      Object.values(settings).some((s) => s.value_label === undefined && typeof s.value === "number"),
      "precondition: a numeric setting with no value_label",
    ).toBe(true);
    expect(
      Object.keys(ri.accepted_slots).every((k) => k in settings),
      "precondition: every accepted slot is also a setting",
    ).toBe(true);

    const a = openStored(caps98.spoken);
    const { container: c } = render(<HowThisWasRead />);
    expect(sorted(slots(c))).toEqual(names);
    for (const n of names) {
      const s = settings[n];
      const r = row(c, n);
      expect(r.hasAttribute("data-slot-refused"), `${n} is used`).toBe(false);
      expect(r.querySelector("span")!.textContent, `${n} carries its served label`).toBe(s.label);
      expect(r.getAttribute("data-slot-source"), `${n} source attribute`).toBe(s.source);
      expect(r.querySelector("[data-slot-source-text]")!.textContent, `${n} source words`).toBe(
        SLOT_SOURCE_WORDS[s.source],
      );
      expect(r.textContent, `${n} value`).toContain(s.value_label ?? String(s.value));
    }
    const res = ri.slot_resolution.program_id;
    expect(row(c, "program_id").textContent).toContain(`"${res.spoken}" → ${settings.program_id.value_label}`);
    expect(c.textContent).toContain(caps98.spoken.body.routing.about.label);
    expect(c.textContent).toContain(caps98.spoken.body.routing.action.label);
    expect(c.textContent).not.toContain("none fitted");
    expect(c.textContent).not.toContain("source not recorded");
    const strip = render(<InterpretationStrip artifact={a} />);
    expect(sorted(slots(strip.container))).toEqual(names);
  });

  it("fallback: none fitted, the reason verbatim, and settings {} reads as none", () => {
    const ri = caps98.fallback.body.resolved_intent;
    expect(ri.no_verb_reason, "precondition: a reason is served").toBeTruthy();
    expect(ri.settings, "precondition: settings served as an EMPTY object, not absent").toEqual({});
    openStored(caps98.fallback);
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("none fitted");
    expect(c.textContent).toContain(ri.no_verb_reason);
    expect(c.textContent).toContain("No settings recorded for this answer.");
    expect(c.querySelectorAll("[data-slot]").length).toBe(0);
  });
});

describe("How this was read: routed answer with an empty no_verb_reason", () => {
  it("composed: a routed answer with no_verb_reason '' shows its action label, not 'none fitted'", () => {
    seed(baseRouting({ fallback: false }), { no_verb_reason: "" });
    const { container: c } = render(<HowThisWasRead />);
    expect(c.textContent).toContain("fin Burn Rate");
    expect(c.textContent).not.toContain("none fitted");
  });
});

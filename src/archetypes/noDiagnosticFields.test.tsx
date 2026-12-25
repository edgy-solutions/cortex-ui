/**
 * SEAL (architect 2026-12-16 and 12-17, via Chris): an engine's diagnostic fields are not shown to an
 * ordinary user. They are kept for the debug view only (the `debugTrace` flag, off by default).
 *
 * Why: under engine E's answers (B1, B2 on 0.4.102) the presentation agent fences the engine's whole
 * flat reply as a KNOWLEDGE_DOCUMENT's `markdown_content`. Cortex decodes the fence and draws the
 * reply as a key/value table, and the trace was one of its rows, drawn in full.
 *
 * The diagnostic fields are the producer's two names for them, censused across every BAML file at
 * invincible-agent 8687b96f: `execution_trace` and `reasoning`. They are written out below, and not
 * imported from the module under test, so that a name dropped from the module turns an arm red.
 * Their neighbours (`reason`, `rationale`, `extracted_metrics`) are not diagnostic and must stay drawn.
 *
 * Every render here goes through SemanticInterpreter, the one place a served component is
 * dispatched, so it covers what the screen draws and not one component in isolation. The
 * engine-E reply is composed exactly as `_render_document_deterministic` composes it
 * (invincible-agent 8687b96f, `agent_fleet/presentation_agent/main.py`): `"```json\n" +
 * json.dumps(reply, indent=2) + "\n```"`. The reply's shape is `GraphExpertResponse` in
 * `baml_shared/baml_src/contracts.baml`.
 *
 * Each "hidden" arm has a control that must FIND the field: the same render with the flag on. A
 * hidden arm whose control also finds nothing would be measuring a render that never drew the
 * reply at all.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { ARCHETYPE_PACKAGES } from "./registry";

/** The producer's diagnostic field names, each with a marker its value carries. */
const DIAGNOSTIC: ReadonlyArray<readonly [key: string, mark: string]> = [
  ["execution_trace", "TRACE-MARK-7f3a"],
  ["reasoning", "REASONING-MARK-5d1b"],
];
const SHORT = "Torque the fitting to the listed value. SHORT-MARK-2c9e";
const valueOf = (mark: string) => `Step 1: ran the graph query. Step 2: formatted the rows. ${mark}`;

/** Engine E's flat reply, as the engine returns it, carrying one diagnostic field. */
const engineReply = (key: string, mark: string, extra: Record<string, unknown> = {}) => ({
  confidence_score: 1.0,
  data: { short_answer: SHORT, tool_list: [], safety_warnings: [] },
  [key]: valueOf(mark),
  ...extra,
});

/** The component the presentation agent composes from it. */
const fencedDocument = (reply: unknown) => ({
  archetype: "KNOWLEDGE_DOCUMENT",
  source_persona: "a persona",
  subject_concept: "a subject",
  markdown_content: "```json\n" + JSON.stringify(reply, null, 2) + "\n```",
});

const draw = (components: Record<string, unknown>[]): HTMLElement =>
  render(<SemanticInterpreter payload={{ components } as never} />).container;

const withFlag = (on: boolean, f: () => void) => {
  if (on) window.localStorage.setItem("cortex.debugTrace", "1");
  try {
    f();
  } finally {
    window.localStorage.removeItem("cortex.debugTrace");
  }
};

afterEach(() => {
  cleanup();
  window.localStorage.removeItem("cortex.debugTrace");
});

describe.each(DIAGNOSTIC)("an ordinary render carries no %s", (key, mark) => {
  it("is off by default: nothing set means the field is not drawn", () => {
    expect(window.localStorage.getItem("cortex.debugTrace")).toBeNull();
    const c = draw([fencedDocument(engineReply(key, mark))]);
    expect(c.textContent).not.toContain(mark);
    expect(c.querySelector(`[data-structured-field="${key}"]`)).toBeNull();
    // The reply WAS drawn: its other rows and its answer are there.
    expect(c.querySelector('[data-structured-field="confidence_score"]')).not.toBeNull();
    expect(c.querySelector('[data-structured-field="data"]')).not.toBeNull();
    expect(c.textContent).toContain("SHORT-MARK-2c9e");
  });

  it("debug view (flag on): the same reply shows the field's row", () => {
    withFlag(true, () => {
      const c = draw([fencedDocument(engineReply(key, mark))]);
      expect(c.querySelector(`[data-structured-field="${key}"]`)?.textContent ?? "").toContain(mark);
    });
  });

  it("nested inside the reply it is hidden too (the rule is the key, at any depth)", () => {
    const nested = { confidence_score: 1.0, data: { short_answer: SHORT, [key]: valueOf(mark) } };
    const off = draw([fencedDocument(nested)]);
    expect(off.textContent).toContain("SHORT-MARK-2c9e");
    expect(off.textContent).not.toContain(mark);
    cleanup();
    withFlag(true, () => expect(draw([fencedDocument(nested)]).textContent).toContain(mark));
  });

  it("the raw section: beside a declared payload it is hidden", () => {
    // A component with no package and no contract gets no raw section at all, so use a packaged
    // archetype's own fixture, plus the field as an undeclared key.
    const [id, pkg] = [...ARCHETYPE_PACKAGES].find(([i]) => i !== "KNOWLEDGE_DOCUMENT")!;
    const comp = { archetype: id, ...(pkg.fixtures[0] as unknown as Record<string, unknown>), [key]: valueOf(mark) };
    const off = draw([comp]);
    expect(off.textContent).not.toContain(mark);
    expect(off.querySelector(`[data-raw-field="${key}"]`)).toBeNull();
    cleanup();
    withFlag(true, () => {
      expect(draw([comp]).querySelector(`[data-raw-field="${key}"]`)?.textContent ?? "").toContain(mark);
    });
  });

  it("every packaged archetype: its fixture plus the field draws no field", () => {
    const shown: string[] = [];
    const shownWhenOn: string[] = [];
    for (const [id, pkg] of ARCHETYPE_PACKAGES) {
      const comp = { archetype: id, ...(pkg.fixtures[0] as unknown as Record<string, unknown>), [key]: valueOf(mark) };
      cleanup();
      if (draw([comp]).textContent?.includes(mark)) shown.push(id);
      cleanup();
      withFlag(true, () => {
        if (draw([comp]).textContent?.includes(mark)) shownWhenOn.push(id);
      });
    }
    expect(ARCHETYPE_PACKAGES.size).toBeGreaterThan(5);
    expect(shown).toEqual([]);
    // The control: with the debug view on, the census does see the field, so the empty list above
    // is a real absence and not a render that never reached the key.
    expect(shownWhenOn.length).toBeGreaterThan(0);
  });
});

describe("the diagnostic fields' neighbours stay drawn", () => {
  // Names one edit away from the diagnostic ones, each with a reason it is shown: `reason` is a
  // refusal's reason, drawn on purpose; `rationale` is what a person typed; `extracted_metrics` are
  // domain values. A rule widened by prefix, or a set that grew one of these, would hide them.
  const NEIGHBOURS: ReadonlyArray<readonly [key: string, mark: string]> = [
    ["reason", "REASON-MARK-8a40"],
    ["rationale", "RATIONALE-MARK-3e72"],
    ["extracted_metrics", "METRICS-MARK-61c9"],
  ];

  it.each(NEIGHBOURS)("%s is drawn with the flag off, beside a hidden diagnostic field", (key, mark) => {
    expect(window.localStorage.getItem("cortex.debugTrace")).toBeNull();
    const c = draw([fencedDocument(engineReply("reasoning", "REASONING-MARK-5d1b", { [key]: `shown ${mark}` }))]);
    expect(c.textContent).not.toContain("REASONING-MARK-5d1b");
    expect(c.querySelector(`[data-structured-field="${key}"]`)?.textContent ?? "").toContain(mark);
  });
});

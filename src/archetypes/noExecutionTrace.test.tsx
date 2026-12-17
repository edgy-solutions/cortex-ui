/**
 * SEAL (architect 2026-12-16, via Chris): an engine's `execution_trace` is not shown to an ordinary
 * user. It is kept for the debug view only (the `debugTrace` flag, off by default).
 *
 * Why: under engine E's answers (B1, B2 on 0.4.102) the presentation agent fences the engine's whole
 * flat reply as a KNOWLEDGE_DOCUMENT's `markdown_content`. Cortex decodes the fence and draws the
 * reply as a key/value table, and the trace was one of its rows, drawn in full.
 *
 * Every render here goes through SemanticInterpreter, the one place a served component is
 * dispatched, so it covers what the screen draws and not one component in isolation. The
 * engine-E reply is composed exactly as `_render_document_deterministic` composes it
 * (invincible-agent 8687b96f, `agent_fleet/presentation_agent/main.py`): `"```json\n" +
 * json.dumps(reply, indent=2) + "\n```"`. The reply's shape is `GraphExpertResponse` in
 * `baml_shared/baml_src/contracts.baml`.
 *
 * Each "hidden" arm has a control that must FIND the trace: the same render with the flag on. A
 * hidden arm whose control also finds nothing would be measuring a render that never drew the
 * reply at all.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { ARCHETYPE_PACKAGES } from "./registry";

const TRACE = "Step 1: ran the graph query. Step 2: formatted the rows. TRACE-MARK-7f3a";
const SHORT = "Torque the fitting to the listed value. SHORT-MARK-2c9e";

/** Engine E's flat reply, as the engine returns it. */
const engineReply = (extra: Record<string, unknown> = {}) => ({
  confidence_score: 1.0,
  data: { short_answer: SHORT, tool_list: [], safety_warnings: [] },
  execution_trace: TRACE,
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

describe("an ordinary render carries no execution trace", () => {
  it("is off by default: nothing set means no trace", () => {
    expect(window.localStorage.getItem("cortex.debugTrace")).toBeNull();
    const c = draw([fencedDocument(engineReply())]);
    expect(c.textContent).not.toContain("TRACE-MARK-7f3a");
    expect(c.querySelector('[data-structured-field="execution_trace"]')).toBeNull();
    // The reply WAS drawn: its other rows and its answer are there.
    expect(c.querySelector('[data-structured-field="confidence_score"]')).not.toBeNull();
    expect(c.querySelector('[data-structured-field="data"]')).not.toBeNull();
    expect(c.textContent).toContain("SHORT-MARK-2c9e");
  });

  it("debug view (flag on): the same reply shows the trace row", () => {
    withFlag(true, () => {
      const c = draw([fencedDocument(engineReply())]);
      expect(c.querySelector('[data-structured-field="execution_trace"]')?.textContent ?? "").toContain("TRACE-MARK-7f3a");
    });
  });

  it("a trace nested inside the reply is hidden too (the rule is the key, at any depth)", () => {
    const nested = { confidence_score: 1.0, data: { short_answer: SHORT, execution_trace: TRACE } };
    const off = draw([fencedDocument(nested)]);
    expect(off.textContent).toContain("SHORT-MARK-2c9e");
    expect(off.textContent).not.toContain("TRACE-MARK-7f3a");
    cleanup();
    withFlag(true, () => expect(draw([fencedDocument(nested)]).textContent).toContain("TRACE-MARK-7f3a"));
  });

  it("the raw section: a trace beside a declared payload is hidden, and a trace alone opens no section", () => {
    // A component with no package and no contract gets no raw section at all, so use a packaged
    // archetype's own fixture, plus the trace as an undeclared key.
    const [id, pkg] = [...ARCHETYPE_PACKAGES].find(([i]) => i !== "KNOWLEDGE_DOCUMENT")!;
    const comp = { archetype: id, ...(pkg.fixtures[0] as unknown as Record<string, unknown>), execution_trace: TRACE };
    const off = draw([comp]);
    expect(off.textContent).not.toContain("TRACE-MARK-7f3a");
    expect(off.querySelector('[data-raw-field="execution_trace"]')).toBeNull();
    cleanup();
    withFlag(true, () => {
      expect(draw([comp]).querySelector('[data-raw-field="execution_trace"]')?.textContent ?? "").toContain("TRACE-MARK-7f3a");
    });
  });

  it("every packaged archetype: its fixture plus a trace draws no trace", () => {
    const shown: string[] = [];
    const shownWhenOn: string[] = [];
    for (const [id, pkg] of ARCHETYPE_PACKAGES) {
      const comp = { archetype: id, ...(pkg.fixtures[0] as unknown as Record<string, unknown>), execution_trace: TRACE };
      cleanup();
      if (draw([comp]).textContent?.includes("TRACE-MARK-7f3a")) shown.push(id);
      cleanup();
      withFlag(true, () => {
        if (draw([comp]).textContent?.includes("TRACE-MARK-7f3a")) shownWhenOn.push(id);
      });
    }
    expect(ARCHETYPE_PACKAGES.size).toBeGreaterThan(5);
    expect(shown).toEqual([]);
    // The control: with the debug view on, the census does see the trace, so the empty list above
    // is a real absence and not a render that never reached the key.
    expect(shownWhenOn.length).toBeGreaterThan(0);
  });
});

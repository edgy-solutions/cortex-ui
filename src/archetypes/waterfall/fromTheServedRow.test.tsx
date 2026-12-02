/**
 * THE WATERFALL FIN WILL SERVE: ON THE MENU FROM ITS OWN ROW'S BLOCK, AND DRAWN FROM A FIXTURE WITH THAT ROW'S RENDER.
 *
 * Architect via Chris, 2026-12-02: "Check the waterfall is on the menu and draws from a fixture."
 *
 * The block below is NOT a capture. invincible-agent #624 (open, merges after the take) adds the one row that declares
 * the class, `policy/overlays/sample/measure_verbs/fin_waterfall_cost_variance.yaml`, read at `0423fd08`. Its
 * `menu:` block is copied verbatim, and `declared_by` is what `src/iagent/menu_blocks.py::_measure_blocks` adds on
 * master (`"mesh:" + row.verb`). `render` is the row's own; the server folds `walk_labels` into `walk.start.label`
 * and `walk.end.label` (`finance_agent/main.py::_walk`), so cortex reads the labels from the walk, never the key.
 * When `GET /menu_blocks` is served with the row, replace `BLOCK_624` with the capture.
 *
 * Both rows share the subject `fin:DeclaredMeasureSeries`, so the arm that matters is that BOTH stay registered:
 * the server picks between them by the answer's `render.shape`, and losing either drops a card.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { assembleCapabilities } from "@/registry/assembleCapabilities";
import { CORTEX_UI_CAPABILITIES } from "@/registry/frontendCapabilities";
import { mergeServedBlocks, readMenuBlocks } from "@/lib/menuBlocks";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { NEGATIVE_START } from "./fixtures";

afterEach(cleanup);

const BLOCK_624 = {
  subject: "fin:DeclaredMeasureSeries",
  archetype: "mesh:Waterfall",
  persona_fit: ["PROGRAM_FINANCE_ANALYST"],
  domain_fit: ["PROGRAM_FINANCE"],
  declared_by: "mesh:finWaterfallCostVariance",
};
const RENDER_624 = { shape: "WATERFALL", value_label: "Cost variance (EV - AC)", unit: "USD" };
const WALK_LABELS_624 = { start: "Actual cost", end: "Earned value" };

describe("#624's waterfall row, on the menu", () => {
  it("adds one WATERFALL row for the measure class, fitted as the row declares, and the flow row stays", () => {
    const { capabilities, report } = mergeServedBlocks(
      assembleCapabilities(CORTEX_UI_CAPABILITIES),
      readMenuBlocks({ composed: true, blocks: [BLOCK_624], invalid: [] }),
    );
    expect(report).toMatchObject({ added: ["fin:DeclaredMeasureSeries -> mesh:Waterfall"], undrawable: [], replaced: [] });
    const forClass = capabilities.filter((c) => c.subject_uri === "fin:DeclaredMeasureSeries").map((c) => [c.object_uri, c.archetype]);
    expect(forClass).toEqual([
      ["mesh:FlowDecomposition", "FLOW_DECOMPOSITION"],
      ["mesh:Waterfall", "WATERFALL"],
    ]);
    const row = capabilities.find((c) => c.archetype === "WATERFALL")!;
    expect([row.persona_fit, row.domain_fit]).toEqual([["PROGRAM_FINANCE_ANALYST"], ["PROGRAM_FINANCE"]]);
  });

  it("without the row's block there is no WATERFALL on the menu (0.4.94 has none)", () => {
    expect(assembleCapabilities(CORTEX_UI_CAPABILITIES).filter((c) => c.archetype === "WATERFALL")).toEqual([]);
  });
});

describe("#624's waterfall, drawn from a fixture", () => {
  it("a served WATERFALL answer with the row's render and walk labels draws as a walk, not refused", () => {
    const walk = NEGATIVE_START.walk as { start: Record<string, unknown>; end: Record<string, unknown> };
    const payload = {
      ...NEGATIVE_START,
      value_label: RENDER_624.value_label,
      render: RENDER_624,
      walk: { start: { ...walk.start, label: WALK_LABELS_624.start }, end: { ...walk.end, label: WALK_LABELS_624.end } },
    };
    const { container } = render(<SemanticInterpreter payload={{ components: [{ archetype: "WATERFALL", ...payload }] }} />);
    expect(container.querySelector('[data-archetype="WATERFALL"]')).not.toBeNull();
    expect(container.querySelector("[data-waterfall-refusal]")).toBeNull();
    const bars = [...container.querySelectorAll("[data-waterfall-bar]")];
    expect(bars.map((b) => b.getAttribute("data-waterfall-bar"))).toEqual(["start", "step", "step", "end"]);
    expect(bars.map((b) => b.querySelector("text:last-of-type")!.textContent)).toEqual(["Actual cost", "Up", "Down", "Earned value"]);
    expect(container.textContent).toContain("Cost variance (EV - AC)");
    expect(container.textContent).toContain("USD");
  });
});

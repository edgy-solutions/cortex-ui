/**
 * WATERFALL reaches the menu only through a served block for its class. Cortex writes no row of its
 * own: the door refuses an archetype the backend has no word for, so a backend that cannot serve the
 * class must never be offered it.
 */
import { describe, expect, it } from "vitest";
import { assembleCapabilities } from "@/registry/assembleCapabilities";
import { CORTEX_UI_CAPABILITIES } from "@/registry/frontendCapabilities";
import { ARCHETYPE_PACKAGES } from "@/archetypes/registry";
import { mergeServedBlocks, readMenuBlocks } from "@/lib/menuBlocks";
import { WATERFALL_CONTRACT } from "./contract";

const block = (archetype: string) => ({
  subject: "x:Subject",
  archetype,
  persona_fit: ["P"],
  domain_fit: ["D"],
  declared_by: "mesh:aVerb",
});
const merge = (...classes: string[]) =>
  mergeServedBlocks(assembleCapabilities(CORTEX_UI_CAPABILITIES), readMenuBlocks({ composed: true, blocks: classes.map(block), invalid: [] }));
const waterfalls = (rows: { archetype: string }[]) => rows.filter((c) => c.archetype === "WATERFALL");

describe("WATERFALL on the menu", () => {
  it("is not there with no served block, nor with blocks for other classes", () => {
    expect(waterfalls(assembleCapabilities(CORTEX_UI_CAPABILITIES))).toHaveLength(0);
    expect(waterfalls(merge("mesh:FlowDecomposition", "mesh:WaterfallX").capabilities)).toHaveLength(0);
    for (const read of [readMenuBlocks(null), readMenuBlocks({ composed: false })]) {
      expect(waterfalls(mergeServedBlocks(assembleCapabilities(CORTEX_UI_CAPABILITIES), read).capabilities)).toHaveLength(0);
    }
  });

  it("a served block for its class puts exactly one row there, last, fitted as served", () => {
    const before = assembleCapabilities(CORTEX_UI_CAPABILITIES).length;
    const { capabilities, report } = merge("mesh:Waterfall");
    expect(report).toMatchObject({ added: ["x:Subject -> mesh:Waterfall"], undrawable: [], replaced: [] });
    expect(capabilities).toHaveLength(before + 1);
    expect(capabilities[before]).toEqual({
      subject_uri: "x:Subject",
      object_uri: "mesh:Waterfall",
      archetype: "WATERFALL",
      component: "Waterfall",
      consumer: undefined,
      layout: "full-width",
      expected_fields: Object.keys(WATERFALL_CONTRACT.fields),
      persona_fit: ["P"],
      domain_fit: ["D"],
      contract: WATERFALL_CONTRACT,
      contract_source: "derived",
    });
  });

  it("an archetype that does not say so is not offered: a block for it stays undrawable", () => {
    const opted = [...ARCHETYPE_PACKAGES.values()].filter((p) => p.servedClass !== undefined).map((p) => [p.id, p.servedClass]);
    expect(opted).toEqual([["WATERFALL", "mesh:Waterfall"]]);
    expect(merge("mesh:ModelExplanation", "mesh:Illustration").report.undrawable).toEqual([
      "x:Subject -> mesh:ModelExplanation",
      "x:Subject -> mesh:Illustration",
    ]);
  });

  it("an assembled row for a class is the template before any package is", () => {
    const assembled = [{ ...assembleCapabilities(CORTEX_UI_CAPABILITIES)[0], subject_uri: "x:Hand", object_uri: "mesh:Waterfall", component: "HandDrawn" }];
    const { capabilities } = mergeServedBlocks(assembled, readMenuBlocks({ composed: true, blocks: [block("mesh:Waterfall")], invalid: [] }));
    expect(capabilities.map((c) => c.component)).toEqual(["HandDrawn", "HandDrawn"]);
  });
});

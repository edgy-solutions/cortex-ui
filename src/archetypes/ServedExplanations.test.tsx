/**
 * The suggested sentence on the ranking card. The shapes are engine-fin's at invincible-agent-0.4.94
 * (8c63f83a, `measures.explanations_for`); the sentences are COMPOSED from its packet's example. The
 * presentation projector at that release drops both keys, so no capture of a drawn one exists.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { ARCHETYPE_PACKAGES } from "./registry";
import { CONTRIBUTION_RANKING_FIXTURES } from "./contribution-ranking/fixtures";

afterEach(cleanup);

const TEXT = "Cost variance is −1.2M; control account 1.2 contributes 60%.";
const ONE = { id: "largest", text: TEXT, filled_from: { variance_total: "-1200000.00", "name_1": "1.2" } };
const HELD = { id: "second", reason: "the answer serves no field for {name_2}" };

const answer = (over: Record<string, unknown>) => ({
  archetype: "CONTRIBUTION_RANKING",
  rows: CONTRIBUTION_RANKING_FIXTURES[0].rows,
  value_unit: "USD",
  ...over,
});
const draw = (over: Record<string, unknown>) =>
  render(<SemanticInterpreter payload={{ components: [answer(over)] } as never} />).container;
const said = (c: HTMLElement) => [...c.querySelectorAll("[data-suggested-sentence]")].map((n) => n.textContent);

describe("the suggested sentence", () => {
  it("is drawn verbatim under the ranking, labelled a suggestion and not a cause, with what filled it", () => {
    const c = draw({ explanations: [ONE] });
    expect(said(c)).toEqual([TEXT]);
    const box = c.querySelector("[data-served-explanations]")!;
    expect(box.textContent).toContain("Suggested sentence · restates the figures above, not a cause");
    expect(box.querySelector("[data-filled-from]")?.textContent).toBe("variance_total-1200000.00name_11.2");
    const list = c.querySelector("ol")!;
    expect(list.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("several are drawn in the order served", () => {
    expect(said(draw({ explanations: [{ ...ONE, text: "b." }, { ...ONE, text: "a." }] }))).toEqual(["b.", "a."]);
  });

  it("a withheld one is named with its served reason, beside one that was written", () => {
    const c = draw({ explanations: [ONE], explanations_withheld: [HELD] });
    expect(said(c)).toEqual([TEXT]);
    expect([...c.querySelectorAll("[data-sentence-withheld]")].map((n) => n.textContent)).toEqual([
      "Suggested sentence not written: the answer serves no field for {name_2}",
    ]);
  });

  it("an entry that cannot be read is counted, never dropped", () => {
    const c = draw({ explanations: [ONE, { id: "x" }, null, { text: " " }], explanations_withheld: [{ id: "y" }] });
    expect(said(c)).toEqual([TEXT]);
    expect(c.querySelector("[data-sentence-unreadable]")?.textContent).toBe("4 served sentences could not be read");
  });

  it.each([
    ["absent", {}],
    ["empty", { explanations: [], explanations_withheld: [] }],
    ["not lists", { explanations: TEXT, explanations_withheld: { reason: "r" } }],
  ])("%s: nothing is drawn for it", (_n, over) => {
    expect(draw(over).querySelector("[data-served-explanations]")).toBeNull();
  });

  it("is the ranking's alone: no other archetype draws one it happens to carry", () => {
    const drew: string[] = [];
    for (const [id, pkg] of ARCHETYPE_PACKAGES) {
      cleanup();
      const fixture = pkg.fixtures[0] as unknown as Record<string, unknown>;
      const { container } = render(
        <SemanticInterpreter payload={{ components: [{ archetype: id, ...fixture, explanations: [ONE] }] } as never} />,
      );
      if (container.querySelector("[data-suggested-sentence]")) drew.push(id);
    }
    expect(ARCHETYPE_PACKAGES.size).toBeGreaterThan(5);
    expect(drew).toEqual(["CONTRIBUTION_RANKING"]);
  });
});

/**
 * THE ANSWER'S ACCOUNT SENTENCE IS DRAWN ONCE, UNDER ANY CARD KIND (ruled 2026-12-12).
 *
 * The real interpreter is used (but for one arm, marked): the defect worth catching is the sentence showing TWICE on a
 * document card (the producer appends it to the document and sends it top-level as well), and a
 * mocked interpreter draws no document.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { Artifact } from "@/api/types";
import { CONTRACTS } from "@/lib/archetypeContracts";
import { splitAccount } from "@/lib/accountText";
import { AnswerBody } from "./AnswerBody";

// The ask card is wired to the send path, which needs a query client. Nothing here sends.
vi.mock("@/hooks/useAgent", () => ({ useAgent: () => ({ sendMessage: vi.fn(), isProcessing: false }) }));

// ONE ARM ONLY stands a stub in for the card: "every declared kind" is a claim about what
// `AnswerBody` adds around a card, and most kinds cannot draw without data of their own.
const stub = vi.hoisted(() => ({ on: false }));
vi.mock("@/components/registry/SemanticInterpreter", async (importActual) => {
  const actual = await importActual<typeof import("@/components/registry/SemanticInterpreter")>();
  const Real = actual.SemanticInterpreter;
  return {
    ...actual,
    SemanticInterpreter: (p: Parameters<typeof Real>[0]) =>
      stub.on ? <i data-stub-kind={(p.payload as { components: { archetype: string }[] }).components[0].archetype} /> : <Real {...p} />,
  };
});

afterEach(() => {
  stub.on = false;
  cleanup();
});

/** Two of the producer's own sentences (`render_account`), newline-joined as it joins them. */
const TEXT = 'This covers FY26-01 to FY26-06; "last quarter" was not applied.\nShowing 10 of 40.';

const RANKING = {
  archetype: "CONTRIBUTION_RANKING",
  source_persona: "finance",
  rows: [{ entity_id: "A1", entity_name: "Item One", contribution: -8, share_of_total: 1, favourable: false }],
};
/** As `_attach_account` leaves a document: the sentence appended after a blank line. */
const doc = (body: string) => ({
  archetype: "KNOWLEDGE_DOCUMENT",
  subject_concept: "Quarterly note",
  markdown_content: `${body}\n\n${TEXT}`,
});

const draw = (components: unknown[], over: Record<string, unknown> = {}) => {
  const artifact = {
    id: "a1",
    question_text: "q",
    summary: "",
    routing: null,
    rendered_output: { components, account_text: TEXT },
    ...over,
  } as unknown as Artifact;
  return render(<AnswerBody artifact={artifact} components={components} />).container;
};
const lines = (c: HTMLElement) => [...c.querySelectorAll("[data-account-text]")].map((n) => n.textContent);
const times = (hay: string | null, needle: string) => (hay ?? "").split(needle).length - 1;

describe("the account sentence under a card", () => {
  it("a finance card, which has no prose of its own, shows it below the card", () => {
    const c = draw([RANKING]);
    expect(lines(c)).toEqual([TEXT]);
    const card = [...c.querySelectorAll("*")].find((n) => n.children.length === 0 && n.textContent?.includes("Item One"));
    expect(card, "the ranking itself did not draw").toBeTruthy();
    expect(
      card!.compareDocumentPosition(c.querySelector("[data-account-text]")!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("every declared card kind gets exactly one line", () => {
    stub.on = true;
    const kinds = Object.keys(CONTRACTS);
    expect(kinds.length).toBeGreaterThan(20);
    const got = kinds.map((archetype) => {
      const c = draw([{ archetype }]);
      const got = `${c.querySelector("[data-stub-kind]")?.getAttribute("data-stub-kind")}:${lines(c).length}`;
      cleanup();
      return got;
    });
    expect(got).toEqual(kinds.map((k) => `${k}:1`));
  });

  it("a document says it once, not twice, and keeps its own body", () => {
    const c = draw([doc("Body of the note.")]);
    expect(lines(c)).toEqual([TEXT]);
    expect(times(c.textContent, "Showing 10 of 40.")).toBe(1);
    expect(c.textContent).toContain("Body of the note.");
  });

  it("is not drawn over a withheld component: it would describe a figure not on screen", () => {
    const c = draw([RANKING], { routing: { fallback: true, fallback_reason: "no_verb_classified" } });
    expect(c.querySelector("[data-fallback-withheld]"), "nothing was withheld").not.toBeNull();
    expect(lines(c)).toEqual([]);
  });

  it("a generalist answer that only ASKS withholds nothing, and still shows it", () => {
    const ask = { archetype: "ELICITATION", slot: "program", disposition: "ask", options: [{ id: "p1", label: "Program One" }], message: "Which program?" };
    const c = draw([ask], { routing: { fallback: true, fallback_reason: "no_verb_classified" } });
    expect(c.querySelector("[data-fallback-disclosure]"), "not the disclosed branch").not.toBeNull();
    expect(c.querySelector("[data-fallback-withheld]")).toBeNull();
    expect(lines(c)).toEqual([TEXT]);
  });

  it.each([["absent", undefined], ["null", null], ["empty", ""], ["blank", " \n"], ["not a string", { a: 1 }]])(
    "%s account_text draws no line",
    (_label, account_text) => {
      expect(lines(draw([RANKING], { rendered_output: { components: [RANKING], account_text } }))).toEqual([]);
    },
  );
});

describe("splitAccount", () => {
  it("takes off only the producer's exact suffix, from the first document, without mutating it", () => {
    const first = doc("One.");
    const components = [RANKING, first, doc("Two.")];
    const before = structuredClone(components);
    const out = splitAccount({ account_text: TEXT }, components).components as Record<string, unknown>[];
    expect(out.map((c) => c.markdown_content)).toEqual([undefined, "One.", `Two.\n\n${TEXT}`]);
    expect(components).toEqual(before);
  });

  it("leaves a document that merely quotes the sentence alone, by identity", () => {
    const components = [{ archetype: "KNOWLEDGE_DOCUMENT", markdown_content: `${TEXT}\n\nMore.` }];
    expect(splitAccount({ account_text: TEXT }, components).components).toBe(components);
  });
});

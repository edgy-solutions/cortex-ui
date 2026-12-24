/**
 * THE ONE VISIBLE CHANGE OF THE MOVE, named instead of hidden behind the parity seal.
 *
 * Before the package, SOURCE_LEDGER had no declaration anywhere: no package, no `CONTRACTS` row.
 * So `rawFieldsOf` returned `no_declaration` and the card got no raw section at all. Being a
 * package gives it a declared set (`reads` + `payload_key`). Under the human's 2026-10-07 ruling,
 * "an archetype draws what it declares, and every other payload key goes in ONE collapsed raw
 * section", every other key the producer sends is now drawn raw.
 *
 * `parity.test.tsx` cannot see this. The fixtures carry only `rows` and `summary`. The producer's
 * projector (`agent_fleet/presentation_agent/main.py`, `_project_rows`, ia `06f6ba72`) also sends
 * `source_persona` and `subject_concept` on every component, plus `state_ref`/`state_version` when
 * the evaluation has them. This file renders that shape and pins what each key does: persona is
 * excused for every kind, and the other three land in the raw section.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { SemanticInterpreter } from "@/components/registry/SemanticInterpreter";
import { rawFieldsOf } from "@/lib/rawFields";
import { LEDGER_FIXTURES } from "./fixtures";

afterEach(cleanup);

const base = LEDGER_FIXTURES[0].component;

/** The projector's envelope, as `_project_rows` builds it, around a fixture's rows and summary. */
const PRODUCED = {
  ...base,
  archetype: "SOURCE_LEDGER",
  source_persona: "finance",
  subject_concept: "mesh:ProgramBrief",
  state_ref: "eval-ref-1",
  state_version: 0,
};

function rawKeysDrawn(component: Record<string, unknown>): string[] {
  const { container } = render(<SemanticInterpreter payload={{ components: [component] }} />);
  return [...container.querySelectorAll("[data-raw-field]")].map((el) => el.getAttribute("data-raw-field") ?? "");
}

describe("SOURCE_LEDGER as a package: the raw section it gains", () => {
  it("is declared now: rawFieldsOf no longer says no_declaration", () => {
    expect(rawFieldsOf({ archetype: "SOURCE_LEDGER" }).status).toBe("raw");
  });

  it("a produced component draws exactly subject_concept, state_ref and state_version raw", () => {
    expect(rawKeysDrawn(PRODUCED).sort()).toEqual(["state_ref", "state_version", "subject_concept"]);
  });

  it("rows, summary and source_persona are never raw: the card or the persona label draws them", () => {
    const drawn = rawKeysDrawn(PRODUCED);
    for (const key of ["rows", "summary", "source_persona"]) expect(drawn).not.toContain(key);
  });

  it("state_version 0 is still drawn: a falsy value is a value", () => {
    const { container } = render(<SemanticInterpreter payload={{ components: [PRODUCED] }} />);
    expect(container.querySelector('[data-raw-field="state_version"]')).not.toBeNull();
  });

  it("the fixture shape (rows and summary only) draws no raw section, which is why parity holds", () => {
    const { container } = render(<SemanticInterpreter payload={{ components: [{ ...base }] }} />);
    expect(container.querySelector("[data-raw-fields]")).toBeNull();
  });
});

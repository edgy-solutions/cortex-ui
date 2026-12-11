import { describe, it, expect } from "vitest";
import { readExampleQuestions } from "./exampleQuestions";

/**
 * The reader of `GET /example_questions`. Referents are invented: cortex holds no domain, engine or verb of its own.
 * The served form (invincible-agent dae054f7, gateway.py ExampleQuestionsResponse): composed, examples
 * [{question, verb, engine, cells}], invalid [{source, reason}], persona, domains, cell_source.
 */
const row = (o: Record<string, unknown> = {}) => ({ question: "How is the thing going?", verb: "mesh:thingStatus", engine: "thing_agent", cells: ["CELL_A"], ...o });
const body = (o: Record<string, unknown> = {}) => ({
  composed: true, examples: [row()], invalid: [], persona: "P", domains: ["CELL_A"], cell_source: "picker", ...o,
});

describe("readExampleQuestions", () => {
  it("ready: question, verb and engine as served; cells are not read", () => {
    expect(readExampleQuestions(body())).toEqual({
      kind: "ready",
      rows: [{ question: "How is the thing going?", verb: "mesh:thingStatus", engine: "thing_agent" }],
      unreadableRows: 0,
      invalid: [],
    });
  });

  it("composed false is not-composed, with the served invalid entries, even when rows came with it", () => {
    const invalid = [{ source: "thing_agent/examples.yaml", reason: "unreadable: OSError" }];
    expect(readExampleQuestions(body({ composed: false, invalid }))).toEqual({ kind: "not-composed", invalid });
  });

  it("composed true with no rows is ready and empty, which is not the same as not-composed", () => {
    expect(readExampleQuestions(body({ examples: [] }))).toEqual({ kind: "ready", rows: [], unreadableRows: 0, invalid: [] });
  });

  it("a reply without persona, domains or cell_source still reads: those keys are not drawn here", () => {
    expect(readExampleQuestions({ composed: true, examples: [row()], invalid: [] }).kind).toBe("ready");
  });

  it("an absent invalid reads as none; an invalid entry of another shape is dropped", () => {
    const { invalid: _drop, ...rest } = body();
    void _drop;
    expect(readExampleQuestions(rest)).toMatchObject({ kind: "ready", invalid: [] });
    const r = readExampleQuestions(body({ invalid: [{ source: "s", reason: "r" }, { source: 1 }, "x"] }));
    expect(r).toMatchObject({ kind: "ready", invalid: [{ source: "s", reason: "r" }] });
  });

  it.each([
    ["not an object", null],
    ["a list", []],
    ["composed not a boolean", body({ composed: "true" })],
    ["composed absent", (({ composed: _c, ...r }) => r)(body())],
    ["examples not a list", body({ examples: {} })],
    ["examples absent", (({ examples: _e, ...r }) => r)(body())],
    ["invalid not a list", body({ invalid: {} })],
  ])("unreadable: %s", (_n, data) => {
    expect(readExampleQuestions(data)).toEqual({ kind: "unreadable" });
  });

  it.each([
    ["not an object", "How is it going?"],
    ["question empty", row({ question: "" })],
    ["question blank", row({ question: "   " })],
    ["question not a string", row({ question: 3 })],
    ["verb empty", row({ verb: "" })],
    ["verb absent", (({ verb: _v, ...r }) => r)(row())],
  ])("a row that is %s is counted unreadable, never drawn, and its neighbours still are", (_n, bad) => {
    const r = readExampleQuestions(body({ examples: [row({ question: "First?" }), bad, row({ question: "Last?" })] }));
    expect(r).toMatchObject({ kind: "ready", unreadableRows: 1 });
    if (r.kind === "ready") expect(r.rows.map((x) => x.question)).toEqual(["First?", "Last?"]);
  });

  it("an empty or absent engine reads as null, and the row is still drawn", () => {
    for (const engine of ["", undefined, 7]) {
      const r = readExampleQuestions(body({ examples: [row({ engine })] }));
      expect(r).toMatchObject({ kind: "ready", rows: [{ engine: null }], unreadableRows: 0 });
    }
  });
});

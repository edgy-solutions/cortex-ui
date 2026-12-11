import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ExampleRow, ExamplesRead } from "@/lib/exampleQuestions";
import type { AskableRead } from "@/lib/askableMeasures";

/**
 * The served example questions, under their own heading in the ask panel, separate from the measures (architect
 * 2026-12-08). Referents are invented. Ask sends the QUESTION as typed text (sendText), never the verb, never a pick.
 */
vi.mock("@/api/client", () => ({ fetchAskableMeasures: vi.fn(), fetchExampleQuestions: vi.fn() }));

import { fetchAskableMeasures, fetchExampleQuestions } from "@/api/client";
import { AskableTrigger } from "./AskableMeasures";
import { usePersonaStore } from "@/store/usePersonaStore";

const ex = vi.mocked(fetchExampleQuestions);
const askable = vi.mocked(fetchAskableMeasures);
const E = (question: string, o: Partial<ExampleRow> = {}): ExampleRow => ({ question, verb: "mesh:aVerb", engine: "an_engine", ...o });
const ready = (rows: ExampleRow[], o: Partial<Extract<ExamplesRead, { kind: "ready" }>> = {}): ExamplesRead => ({
  kind: "ready", rows, unreadableRows: 0, invalid: [], ...o,
});
const measures: AskableRead = {
  kind: "ready",
  rows: [{ verb: "mesh:mVerb", name: "A measure", description: "d", phrasings: [], shape: null, unit: null, exampleAsk: null, groupLabel: null }],
  unreadableRows: 0,
  invalid: [],
  cell: { persona: "P", domains: ["D"], cellSource: "picker" },
};

let sendAsk: ReturnType<typeof vi.fn>;
let sendText: ReturnType<typeof vi.fn>;
const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AskableTrigger sendAsk={sendAsk as never} sendText={sendText as never} />
    </QueryClientProvider>,
  );
const open = () => fireEvent.click(document.querySelector("[data-askable-trigger]")!);
const section = () => document.querySelector<HTMLElement>("[data-examples-section]");
const state = () => section()?.querySelector("[data-examples-state]")?.getAttribute("data-examples-state");
const settle = async (s: string) => waitFor(() => expect(state()).toBe(s));

beforeEach(() => {
  ex.mockReset();
  askable.mockReset();
  askable.mockResolvedValue(measures);
  sendAsk = vi.fn(() => true);
  sendText = vi.fn(() => true);
  usePersonaStore.setState({ entitlements: { user_id: "u", source: "topaz", default: null, cells: [] }, entitlementsError: null, entitlementsLoading: false, selectedPersona: null, selectedDomains: [] } as never);
});
afterEach(() => {
  cleanup();
  usePersonaStore.setState({ ownerSub: null, entitlements: null } as never);
});

describe("the heading", () => {
  it("examples sit under their own heading, apart from the measures, and neither list is inside the other", async () => {
    ex.mockResolvedValue(ready([E("How is it going?")]));
    mount();
    open();
    await settle("ready");
    await waitFor(() => expect(document.querySelector('[data-askable-state="ready"]')).not.toBeNull());
    const exS = section()!;
    const mS = document.querySelector<HTMLElement>("[data-measures-section]")!;
    expect(exS.querySelector("h3")?.textContent).toBe("Example questions");
    expect(mS.querySelector("h3")?.textContent).toBe("Measures you can ask");
    expect(exS.contains(mS) || mS.contains(exS)).toBe(false);
    expect(exS.querySelectorAll("[data-example-row]")).toHaveLength(1);
    expect(exS.querySelectorAll("[data-askable-row]")).toHaveLength(0);
    expect(mS.querySelectorAll("[data-example-row]")).toHaveLength(0);
  });
});

describe("the rows", () => {
  it("every served example, in served order, its text exactly the question; the verb is never drawn as words", async () => {
    const rows = [E("Second thing first?", { verb: "mesh:zLast" }), E("Then the first?", { verb: "mesh:aFirst", engine: "other_engine" })];
    ex.mockResolvedValue(ready(rows));
    mount();
    open();
    await settle("ready");
    const drawn = [...section()!.querySelectorAll("[data-example-row]")];
    expect(drawn.map((li) => li.querySelector("[data-example-question]")?.textContent)).toEqual(rows.map((r) => r.question));
    expect(drawn.map((li) => li.getAttribute("data-verb"))).toEqual(rows.map((r) => r.verb));
    expect(drawn.map((li) => li.getAttribute("data-engine"))).toEqual(rows.map((r) => r.engine));
    expect(section()!.textContent).not.toContain("mesh:");
    expect(section()!.textContent).not.toContain("other_engine");
  });

  it("Ask sends the question as typed text, alone, and closes the panel; no pick is sent", async () => {
    ex.mockResolvedValue(ready([E("Where did it come from?", { verb: "mesh:whereFrom" })]));
    mount();
    open();
    await settle("ready");
    fireEvent.click(section()!.querySelector("[data-example-ask]")!);
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(sendText.mock.calls[0]).toEqual(["Where did it come from?"]);
    expect(sendAsk).not.toHaveBeenCalled();
    expect(document.querySelector("[data-askable-panel]")).toBeNull();
  });

  it("a send refused with a reason says it on the row and the panel stays open", async () => {
    sendText = vi.fn(() => ({ notSent: "Your access is still loading." }));
    ex.mockResolvedValue(ready([E("Is it on track?")]));
    mount();
    open();
    await settle("ready");
    fireEvent.click(section()!.querySelector("[data-example-ask]")!);
    expect(section()!.querySelector("[data-example-notsent]")?.textContent).toBe("Your access is still loading.");
    expect(document.querySelector("[data-askable-panel]")).not.toBeNull();
  });

  it("a send that did not go (false) leaves the panel open and says nothing", async () => {
    sendText = vi.fn(() => false);
    ex.mockResolvedValue(ready([E("Is it on track?")]));
    mount();
    open();
    await settle("ready");
    fireEvent.click(section()!.querySelector("[data-example-ask]")!);
    expect(document.querySelector("[data-askable-panel]")).not.toBeNull();
    expect(section()!.querySelector("[data-example-notsent]")).toBeNull();
  });

  it("unreadable rows are counted beside the drawn ones", async () => {
    ex.mockResolvedValue(ready([E("One?")], { unreadableRows: 2 }));
    mount();
    open();
    await settle("ready");
    expect(section()!.querySelector("[data-examples-unreadable-rows]")?.textContent).toBe("2 examples came back unreadable and are not shown.");
  });
});

describe("states", () => {
  it("loading", async () => {
    ex.mockReturnValue(new Promise(() => {}));
    mount();
    open();
    await settle("loading");
    expect(section()!.querySelector("[data-examples-state]")?.textContent).toBe("Loading example questions…");
  });

  it("unreachable, and Retry refetches", async () => {
    ex.mockResolvedValue(null);
    mount();
    open();
    await settle("unreachable");
    expect(section()!.textContent).toContain("Can't load the example questions.");
    fireEvent.click(section()!.querySelector("[data-examples-retry]")!);
    await waitFor(() => expect(ex).toHaveBeenCalledTimes(2));
  });

  it("unreadable", async () => {
    ex.mockResolvedValue({ kind: "unreadable" });
    mount();
    open();
    await settle("unreadable");
  });

  it("refused: the server's words, never an empty list", async () => {
    ex.mockResolvedValue({ kind: "refused", refusal: { status: 403, code: "cell_not_entitled", reason: "Not your cell." } });
    mount();
    open();
    await settle("refused");
    const el = section()!.querySelector("[data-examples-state]")!;
    expect(el.textContent).toBe("Not your cell.");
    expect(el.getAttribute("data-examples-refusal-code")).toBe("cell_not_entitled");
    expect(section()!.textContent).not.toContain("No example questions");
  });

  it("not-composed reads as a read that failed, never as none, with the served invalid entries", async () => {
    ex.mockResolvedValue({ kind: "not-composed", invalid: [{ source: "an_engine/examples.yaml", reason: "unreadable: OSError" }] });
    mount();
    open();
    await settle("not-composed");
    expect(section()!.textContent).toContain("The example questions could not be read.");
    expect(section()!.textContent).not.toContain("No example questions");
    expect(section()!.querySelector("[data-examples-invalid]")?.textContent).toBe("an_engine/examples.yaml: could not be read");
    expect(section()!.querySelector("[data-examples-retry]")).not.toBeNull();
  });

  it("composed and empty, with nothing left out, says none is declared for your access", async () => {
    ex.mockResolvedValue(ready([]));
    mount();
    open();
    await settle("empty");
    expect(section()!.textContent).toBe("Example questionsNo example questions are declared for your access.");
  });

  it("composed and empty with a file left out is not 'none': the refused file is named, its reason verbatim", async () => {
    ex.mockResolvedValue(ready([], { invalid: [{ source: "an_engine/examples.yaml", reason: "example 2: missing key: verb" }] }));
    mount();
    open();
    await settle("partly-read");
    expect(section()!.textContent).toContain("Some example questions were left out");
    expect(section()!.textContent).not.toContain("No example questions are declared");
    expect(section()!.querySelector("[data-examples-invalid]")?.textContent).toBe("an_engine/examples.yaml: example 2: missing key: verb");
  });

  it("composed and empty with a file that could not be read says so", async () => {
    ex.mockResolvedValue(ready([], { invalid: [{ source: "an_engine/examples.yaml", reason: "unreadable: UnicodeDecodeError" }] }));
    mount();
    open();
    await settle("partly-read");
    expect(section()!.textContent).toContain("Some example questions could not be read");
  });

  it("served rows with an invalid entry draw both", async () => {
    ex.mockResolvedValue(ready([E("Kept?")], { invalid: [{ source: "b/examples.yaml", reason: "ambiguous: a/examples.yaml declares the same verb (mesh:x)" }] }));
    mount();
    open();
    await settle("ready");
    expect(section()!.querySelectorAll("[data-example-row]")).toHaveLength(1);
    expect(section()!.querySelector("[data-examples-invalid-reason]")?.getAttribute("data-examples-invalid-reason")).toContain("ambiguous");
  });
});

describe("the cell", () => {
  it("is fetched under the ask's cell, the same one the measures list is fetched under", async () => {
    usePersonaStore.setState({
      entitlements: { user_id: "u", source: "topaz", default: null, cells: [{ persona: "P1", domain: "D1" }] },
      selectedPersona: "P1",
      selectedDomains: ["D1"],
    } as never);
    ex.mockResolvedValue(ready([E("One?")]));
    mount();
    open();
    await settle("ready");
    await waitFor(() => expect(askable).toHaveBeenCalled());
    expect(ex.mock.calls[0][0]).toEqual(askable.mock.calls[0][0]);
    expect(ex.mock.calls[0][0]).toEqual({ active_persona: "P1", active_domains: ["D1"] });
    // A persona switch is a different list: refetched under the new cell.
    usePersonaStore.setState({
      entitlements: { user_id: "u", source: "topaz", default: null, cells: [{ persona: "P2", domain: "D1" }] },
      selectedPersona: "P2",
    } as never);
    await waitFor(() => expect(ex).toHaveBeenCalledTimes(2));
    expect(ex).toHaveBeenLastCalledWith({ active_persona: "P2", active_domains: ["D1"] });
  });

  it("nothing is fetched while the ask itself could not be sent", async () => {
    usePersonaStore.setState({ entitlements: null, entitlementsLoading: true } as never);
    mount();
    open();
    await screen.findByText((_, el) => el?.getAttribute("data-askable-state") === "not-ready");
    expect(section()).toBeNull();
    expect(ex).not.toHaveBeenCalled();
  });
});

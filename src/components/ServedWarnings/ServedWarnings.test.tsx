/**
 * A warning carried by an option is drawn whole, above anything that can be chosen.
 *
 * ORIGIN of WALK_WARNINGS: invincible-agent #605 at b2cd30c8, `walk-MRAD-ARR-0417.json` — the
 * producer's CONTRACT FIXTURE, not a capture. No wire carries `warnings` to cortex yet: the propose
 * template's options do not cite it. The two roads below are the two the options already travel
 * (`GET /cases/{id}` and the task row's payload). Replace with a capture when one is served.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/api/client", () => ({ actOnHumanTask: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ServedWarnings } from "./ServedWarnings";
import { readServedWarnings, warningChoicesOf, warningsFullyRead } from "@/lib/servedWarnings";
import { ApprovalTaskCard, type ApprovalTaskPayload } from "@/components/ApprovalTask/ApprovalTaskCard";
import { WorkflowCase } from "@/archetypes/workflow-case/Card";
import { WORKFLOW_CASE_FIXTURES } from "@/archetypes/workflow-case/fixtures";
import type { WorkflowCasePayload } from "@/archetypes/workflow-case/contract";
import { readWorkflowCasePayload } from "@/lib/cases";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";

afterEach(() => {
  cleanup();
  useHumanTaskStore.setState({ tasks: [] });
});

const WALK_WARNINGS = [
  { dmc: "ODMRAD-A-34-10-01-00A-520A-A", warning: "warning 1", text: "Disconnect power before removal." },
  { dmc: "ODMRAD-A-34-10-01-00A-720A-A", warning: "warning 1", text: "Disconnect power before removal." },
];
const VERBS = [["replace_now", "Replace now"], ["defer", "Defer with restriction"]] as const;
const optionsWith = (warnings: unknown[]) =>
  VERBS.map(([verb, label], i) => ({ verb, label, takes_offline: true, ...(warnings[i] === undefined ? {} : { warnings: warnings[i] }) }));
const both = (w: unknown) => optionsWith([w, w]);

const BASE = WORKFLOW_CASE_FIXTURES[0].payload;
const WF = BASE.instances[0].workflow_id;

/** Road 1: the case's own key, as `project_options` builds it, through the real reader. */
function drawCase(opts: Record<string, unknown>[]): HTMLElement {
  const options = opts.map(({ verb, label, ...data }) => ({ id: verb, label, data, artifact_uri: null }));
  const read = readWorkflowCasePayload(JSON.parse(JSON.stringify({ ...BASE, options, options_declaration: null })));
  if (!read.ok) throw new Error(read.detail);
  return render(<WorkflowCase case={read.payload} />).container;
}
/** Road 2: the pending task's payload, on the case card. */
function drawCaseFromTask(opts: unknown[]): HTMLElement {
  const { options: _o, options_declaration: _d, ...rest } = BASE;
  useHumanTaskStore.setState({
    tasks: [
      {
        id: "r1", taskId: `${WF}:propose`, workflowId: WF, audience: "a", kind: "some_approval", status: "pending",
        title: "", summary: "", requestedBy: "", subjectRef: null, createdAt: 0, payload: { options: opts },
      } as unknown as HumanTask,
    ],
  });
  return render(<WorkflowCase case={rest as WorkflowCasePayload} />).container;
}
/** Road 2 again: the same payload on the generic approval card. */
function drawTask(opts: unknown[]): HTMLElement {
  const task = {
    task_id: "t1", kind: "some_approval", task_state: "pending", title: "Choose", summary: "A summary", audience: "a",
    requested_by: "b", subject_ref: null, payload: { options: opts },
    declaration: { kind: "some_approval", declared: true, archetype: "APPROVAL_TASK", badge: "", title: "", accepts: ["replace_now", "defer"], reason_required: [] },
  } as unknown as ApprovalTaskPayload;
  return render(<ApprovalTaskCard task={task} />).container;
}

const ROADS: [string, (o: Record<string, unknown>[]) => HTMLElement][] = [
  ["case options", drawCase],
  ["case from the task", drawCaseFromTask],
  ["approval card", drawTask],
];
const texts = (c: HTMLElement) => [...c.querySelectorAll("[data-warning-text]")].map((e) => e.textContent);
const block = (c: HTMLElement) => c.querySelector("[data-served-warnings]");

describe.each(ROADS)("%s", (_n, draw) => {
  it("draws both entries whole: two modules with the same words are two warnings", () => {
    const c = draw(both(WALK_WARNINGS));
    expect(c.querySelectorAll("[data-served-warnings]"), "drawn once, not once per option").toHaveLength(1);
    expect(texts(c)).toEqual(["Disconnect power before removal.", "Disconnect power before removal."]);
    expect([...c.querySelectorAll("[data-warning-source]")].map((e) => e.textContent)).toEqual(WALK_WARNINGS.map((w) => w.dmc));
    expect([...c.querySelectorAll("[data-warning-label]")].map((e) => e.textContent)).toEqual(["warning 1", "warning 1"]);
    expect(c.querySelector("[data-warning-on]"), "every option carries them").toBeNull();
  });

  it("the module is beside the label, above the words, so two called warning 1 read apart", () => {
    const c = draw(both(WALK_WARNINGS));
    expect([...c.querySelectorAll("[data-served-warning]")].map((e) => [...e.children].map((x) => x.textContent))).toEqual([
      ["warning 1, ODMRAD-A-34-10-01-00A-520A-A", "Disconnect power before removal."],
      ["warning 1, ODMRAD-A-34-10-01-00A-720A-A", "Disconnect power before removal."],
    ]);
  });

  it("is prominent: an alert, its own heading, larger than the card's text, never collapsed or cut", () => {
    const c = draw(both(WALK_WARNINGS));
    const b = block(c)!;
    expect(b.getAttribute("role")).toBe("alert");
    expect(b.querySelector("h4")!.textContent).toBe("2 warnings");
    expect(b.className).toContain("border-2 border-red-500");
    expect(b.closest("details")).toBeNull();
    expect(b.outerHTML).not.toMatch(/truncate|line-clamp|max-h-|overflow-hidden|<details|text-ellipsis/);
    for (const e of b.querySelectorAll("[data-warning-text]")) {
      expect(e.className).toContain("text-base font-semibold");
      expect(e.className).toContain("text-white");
    }
  });

  it("comes before every option and every verb", () => {
    const c = draw(both(WALK_WARNINGS));
    const after = [...c.querySelectorAll("[data-option], [data-verb], [data-stages], [data-history]")];
    expect(after.length).toBeGreaterThan(0);
    for (const e of after) expect(block(c)!.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a long text is drawn to its last word", () => {
    const text = `${"Isolate the circuit and confirm zero energy. ".repeat(60)}LAST WORD`;
    expect(texts(draw(both([{ dmc: "D", warning: null, text }])))).toEqual([text]);
  });

  it("a null label draws no label and loses nothing else", () => {
    const c = draw(both([{ ...WALK_WARNINGS[0], warning: null }]));
    expect(c.querySelector("[data-warning-label]")).toBeNull();
    expect(c.querySelector("[data-warning-heading]")!.textContent).toBe("ODMRAD-A-34-10-01-00A-520A-A");
    expect(texts(c)).toEqual(["Disconnect power before removal."]);
    expect(block(c)!.querySelector("h4")!.textContent).toBe("1 warning");
  });

  it("a warning on one option names it, and the other's empty list is not called safe", () => {
    const c = draw(optionsWith([WALK_WARNINGS, []]));
    expect([...c.querySelectorAll("[data-warning-on]")].map((e) => e.textContent)).toEqual(["On: Replace now", "On: Replace now"]);
    expect(c.querySelector("[data-warnings-none-listed]")!.textContent).toBe(
      "Warnings: the source that was read lists none on Defer with restriction. That does not say none apply.",
    );
  });

  it.each<[string, unknown, string]>([
    ["an entry with no text", [{ dmc: "D", warning: "w" }], "1 warning entry"],
    ["a blank text", [{ dmc: "D", warning: "w", text: "  " }], "1 warning entry"],
    ["an entry that is a string", ["Disconnect power"], "1 warning entry"],
    ["a list that is not one", "Disconnect power", "1 warning entry"],
    ["an object", { text: "Disconnect power" }, "1 warning entry"],
  ])("%s is said, not hidden", (_what, value, says) => {
    const c = draw(optionsWith([value]));
    expect(block(c)!.getAttribute("role")).toBe("alert");
    expect(c.querySelector("[data-warnings-unreadable]")!.textContent).toBe(`${says} could not be read. Read the source before deciding.`);
  });

  it("an unreadable entry does not take the readable ones with it", () => {
    const c = draw(optionsWith([[7, WALK_WARNINGS[0], null]]));
    expect(texts(c)).toEqual(["Disconnect power before removal."]);
    expect(c.querySelector("[data-warnings-unreadable]")!.getAttribute("data-warnings-unreadable")).toBe("2");
  });

  it("null, an empty list and no key are three different answers", () => {
    const asked = draw(both(null));
    expect(asked.querySelector("[data-warnings-not-asked]")!.textContent).toBe("Warnings were not asked for.");
    expect(asked.querySelector("[data-warnings-none-listed]")).toBeNull();
    expect(block(asked)!.getAttribute("role")).toBeNull();
    cleanup();
    useHumanTaskStore.setState({ tasks: [] });
    const none = draw(both([]));
    expect(none.querySelector("[data-warnings-none-listed]")!.textContent).toBe(
      "Warnings: the source that was read lists none. That does not say none apply.",
    );
    expect(none.querySelector("[data-warnings-not-asked]")).toBeNull();
    expect(block(none)!.textContent).not.toMatch(/no warnings|safe/i);
    cleanup();
    useHumanTaskStore.setState({ tasks: [] });
    expect(block(draw(both(undefined)))).toBeNull();
  });
});

describe("the option's own field list", () => {
  it("does not repeat a list the block drew, and keeps every other field", () => {
    const c = drawCase(both(WALK_WARNINGS));
    const fields = [...c.querySelectorAll("[data-option]")].map((o) =>
      [...o.querySelectorAll(":scope > dl > [data-option-field]")].map((f) => f.getAttribute("data-option-field")),
    );
    expect(fields).toEqual([["takes_offline"], ["takes_offline"]]);
  });

  it("keeps the raw value of a list the block could not wholly read", () => {
    const c = drawCase(optionsWith([["Disconnect power"]]));
    const f = c.querySelector('[data-option-field="warnings"]');
    expect(f?.textContent).toContain("Disconnect power");
  });

  it("wholly read means every entry", () => {
    for (const v of [null, [], WALK_WARNINGS]) expect(warningsFullyRead(v)).toBe(true);
    for (const v of ["x", {}, undefined, [WALK_WARNINGS[0], 1]]) expect(warningsFullyRead(v)).toBe(false);
  });

  it("drops a drill token from an option's fields", () => {
    const c = drawCase(VERBS.map(([verb, label]) => ({ verb, label, cost: { row_count: 2, drill: "fd1.T" }, drill: "fd1.T" })));
    expect(c.innerHTML).not.toContain("fd1.T");
    expect(c.querySelector("[data-option]")!.textContent).toContain("Row count");
  });
});

describe("the reader", () => {
  it("reads only a list of choices, and only the key", () => {
    for (const p of [null, undefined, "x", [], {}, { options: {} }, { options: "x" }, { warnings: WALK_WARNINGS }]) {
      expect(readServedWarnings(warningChoicesOf(p))).toBeNull();
    }
    expect(warningChoicesOf({ options: [null, 3, { verb: "v" }, { verb: "v", label: "L" }] }).map((c) => c.label)).toEqual(["v", "L"]);
  });

  it("the same module, label and words is one warning, named by the options that carry it", () => {
    const read = readServedWarnings([
      { label: "A", data: { warnings: [WALK_WARNINGS[0], WALK_WARNINGS[0]] } },
      { label: "B", data: { warnings: [WALK_WARNINGS[0], { ...WALK_WARNINGS[0], warning: "warning 2" }] } },
      { label: "C", data: {} },
    ])!;
    expect(read.warnings.map((w) => [w.label, w.on])).toEqual([["warning 1", ["A", "B"]], ["warning 2", ["B"]]]);
    expect(read.choices).toBe(3);
    expect([read.notAsked, read.noneListed], "an option with no key claims nothing").toEqual([[], []]);
  });

  it("an entry with no module says so", () => {
    render(<ServedWarnings read={readServedWarnings([{ label: "A", data: { warnings: [{ text: "T" }] } }])} />);
    expect(screen.getByText("source module not stated")).toBeTruthy();
  });

  it("names no workflow, kind or verb", () => {
    for (const f of ["src/lib/servedWarnings.ts", "src/components/ServedWarnings/ServedWarnings.tsx"]) {
      expect(readFileSync(join(process.cwd(), f), "utf8"), f).not.toMatch(/maint|fault|s1000d|replace_now|safety/i);
    }
  });
});

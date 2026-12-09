/**
 * A FAILED CASE KEEPS ITS CARD AND SHOWS THE FAILURE (architect via Chris, 2026-12-08), behind `caseFailures`.
 * The notice lives in `TaskActBlocked`, which every acting card mounts; invented referents throughout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { ApprovalTaskCard, type ApprovalTaskPayload } from "./ApprovalTaskCard";
import { CaseFailedNotice } from "./TaskActParts";
import { useHumanTaskStore, type HumanTask } from "@/store/useHumanTaskStore";
import { taskToArtifact } from "@/lib/taskArtifact";

const DECL = {
  kind: "widget_review", declared: true, archetype: "APPROVAL_TASK", badge: "", title: "Widget review",
  accepts: ["keep_widget", "swap_widget"], reason_required: [] as string[],
};
const row = (o: Partial<HumanTask> = {}): HumanTask => ({
  id: "row-w1", taskId: "utask-w1", workflowId: "wf-w1", audience: "widget_review:bench-3", kind: "widget_review",
  status: "approved", decision: "keep_widget", title: "Widget W-7: choose", summary: "", requestedBy: "",
  subjectRef: "widget:W-7", createdAt: 1_700_000_000_000, caseId: "case-widget-1", declaration: DECL, ...o,
});
const seed = (o: Partial<HumanTask> = {}) => useHumanTaskStore.setState({ tasks: [row(o)] });
const cardFromStore = (): ApprovalTaskPayload =>
  (taskToArtifact(useHumanTaskStore.getState().tasks[0]).rendered_output!.components[0] as unknown as { task: ApprovalTaskPayload }).task;
const notice = () => document.querySelector<HTMLElement>("[data-case-failed]");
const FAILED = { workflow: "widget-review" };

beforeEach(() => {
  useHumanTaskStore.getState().reset();
  window.localStorage.setItem("cortex.caseFailures", "1");
});
afterEach(() => {
  cleanup();
  window.localStorage.removeItem("cortex.caseFailures");
});

describe("CaseFailedNotice", () => {
  it("flag on, decided row marked: heading and the workflow", () => {
    seed({ caseFailure: FAILED });
    render(<CaseFailedNotice taskId="utask-w1" />);
    expect(notice()!.textContent).toContain("this task's case failed");
    expect(notice()!.textContent).toContain("failed in widget-review");
  });

  it("flag off: nothing", () => {
    window.localStorage.removeItem("cortex.caseFailures");
    seed({ caseFailure: FAILED });
    render(<CaseFailedNotice taskId="utask-w1" />);
    expect(notice()).toBeNull();
  });

  it("workflow null: heading only", () => {
    seed({ caseFailure: { workflow: null } });
    render(<CaseFailedNotice taskId="utask-w1" />);
    expect(notice()!.textContent).toContain("this task's case failed");
    expect(notice()!.textContent).not.toContain("failed in");
  });

  it("a PENDING row with a caseFailure: nothing", () => {
    seed({ status: "pending", decision: undefined, caseFailure: FAILED });
    render(<CaseFailedNotice taskId="utask-w1" />);
    expect(notice()).toBeNull();
  });

  it("a row with no mark: nothing", () => {
    seed();
    render(<CaseFailedNotice taskId="utask-w1" />);
    expect(notice()).toBeNull();
  });
});

describe("through a real decided ApprovalTaskCard", () => {
  it("flag on: the notice shows, and no verb is offered", () => {
    seed({ caseFailure: FAILED });
    render(<ApprovalTaskCard task={cardFromStore()} />);
    expect(document.querySelector("[data-task-settled]")).not.toBeNull();
    expect(document.querySelectorAll("[data-verb]").length).toBe(0);
    expect(notice()!.textContent).toContain("failed in widget-review");
  });

  it("flag off: no notice on the same card", () => {
    window.localStorage.removeItem("cortex.caseFailures");
    seed({ caseFailure: FAILED });
    render(<ApprovalTaskCard task={cardFromStore()} />);
    expect(notice()).toBeNull();
  });
});

describe("population", () => {
  const SRC = path.resolve(__dirname, "../..");
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
    });
  const actors = walk(SRC).filter((f) => /\buseTaskAct\(/.test(fs.readFileSync(f, "utf8")));

  it("the census finds the acting cards (a floor)", () => {
    expect(actors.length).toBeGreaterThanOrEqual(5);
  });
  it("each of them draws <TaskActBlocked", () => {
    const missing = actors.filter((f) => !/<TaskActBlocked\b/.test(fs.readFileSync(f, "utf8")));
    expect(missing.map((f) => path.relative(SRC, f))).toEqual([]);
  });
  it("TaskActBlocked mounts <CaseFailedNotice", () => {
    const src = fs.readFileSync(path.join(SRC, "components/ApprovalTask/TaskActParts.tsx"), "utf8");
    const body = src.slice(src.indexOf("export function TaskActBlocked"), src.indexOf("export function CaseFailedNotice"));
    expect(body).toMatch(/<CaseFailedNotice\b/);
  });
});

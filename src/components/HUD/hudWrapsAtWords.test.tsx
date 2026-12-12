/**
 * THE HUD BREAKS LINES AT WORD BOUNDARIES — the architect's 2026-12-11 order, from Chris's
 * screenshots at narrow width: "Wrap at word boundaries, and let long URLs break only at slashes
 * or dots."
 *
 * Two arms:
 *  - the CENSUS: no file in this directory asks for a mid-word break. Keyed on the directory, not
 *    on the eight sites that had one, so a ninth added tomorrow is caught too.
 *  - a RENDERED site: a task's subject URL draws a `<wbr>` after its slashes and dots, the text
 *    reads unchanged, and the container's class is `break-normal`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render } from "@testing-library/react";

const SUBJECT = "https://records.lindqvist.example/cases/c-17.json";

vi.mock("@/store/useCanvasStore", () => ({
  useCurrentArtifact: () => ({
    id: "a-1",
    task_ref: {
      taskId: "t-1",
      workflowId: null,
      kind: "lindqvist_review",
      task_state: "pending",
      audience: "reviewers",
      requestedBy: "",
      subjectRef: SUBJECT,
    },
  }),
}));

afterEach(cleanup);

/** Tailwind classes and inline styles that break a word at an arbitrary letter. */
const MID_WORD = /\b(break-all|break-words|wrap-anywhere|wrap-break-word)\b|wordBreak|overflowWrap|word-break|overflow-wrap/;

describe("the HUD asks for no mid-word break", () => {
  const dir = __dirname;
  const files = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));

  it("reads the whole directory (a census of nothing passes)", () => {
    expect(files.length).toBeGreaterThanOrEqual(13);
    expect(files).toContain("HowThisWasRead.tsx");
  });

  it("no source file in src/components/HUD carries a mid-word break", () => {
    const offenders = files.filter((f) => MID_WORD.test(readFileSync(path.join(dir, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("a rendered HUD value", () => {
  it("draws a task's subject URL with breaks only after slashes and dots", async () => {
    const { TaskContextCard } = await import("./TaskContextCard");
    const { container } = render(<TaskContextCard />);
    const value = [...container.querySelectorAll("span")].find((s) => s.textContent === SUBJECT);
    expect(value, "the subject row did not draw the URL as one text").toBeDefined();
    expect(value!.className).toContain("break-normal");
    // https:// | records. | lindqvist. | example/ | cases/ | c-17. | json  → six breaks
    expect(value!.querySelectorAll("wbr")).toHaveLength(6);
  });
});

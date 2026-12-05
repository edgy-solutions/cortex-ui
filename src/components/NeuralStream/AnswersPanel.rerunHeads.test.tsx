/**
 * `answerControls` flag: the list holds ONE entry per re-run chain, the newest. Off, the list is what it
 * was. The chain is read from the store's `rerunOf` (new id -> the id it re-ran).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { Artifact } from "@/api/types";

vi.mock("./LiveAnswerStrip", () => ({ LiveAnswerStrip: () => null }));
vi.mock("./useLiveStages", () => ({ useLiveStages: () => ({ active: false }) }));

import { AnswersPanel } from "./AnswersPanel";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useAnswerPanelStore } from "@/store/useAnswerPanelStore";
import { readAnswersPage, summaryToArtifact } from "@/lib/answersWire";

const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
// Invented names: a first link, its re-run, the re-run's re-run, and an unrelated answer.
const NAMES = ["link one", "link two", "link three", "unrelated"];
const stubs = (): Artifact[] =>
  readAnswersPage({
    items: NAMES.map((n, i) => ({ id: `id-${i}`, ts: NOW - i * 3_600_000, title: n, summary: `summary ${n}`, type: "answer", status: "complete", subject: null, archived: false })),
    page: 1, size: 50, total: 4,
  })!.items.map(summaryToArtifact);

const drawn = () => NAMES.filter((n) => document.body.textContent!.includes(`summary ${n}`));

beforeEach(() => {
  useAnswerPanelStore.setState({ sortMode: "TIME", search: "" });
  useCanvasStore.setState({ artifacts: stubs(), rerunOf: { "id-1": "id-0", "id-2": "id-1" } });
});
afterEach(() => {
  cleanup();
  window.localStorage.removeItem("cortex.answerControls");
  useCanvasStore.setState({ artifacts: [], rerunOf: {} });
});

describe("one list entry per chain", () => {
  it("control: flag off, every answer is listed", () => {
    render(<AnswersPanel />);
    expect(drawn()).toEqual(NAMES);
  });
  it("flag on: the newest of the chain and the unrelated answer only", () => {
    window.localStorage.setItem("cortex.answerControls", "1");
    render(<AnswersPanel />);
    expect(drawn()).toEqual(["link three", "unrelated"]);
  });
});

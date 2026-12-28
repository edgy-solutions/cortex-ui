import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { HowThisWasRead } from "./HowThisWasRead";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useInterviewStore, type Message } from "@/store/useInterviewStore";
import type { Artifact } from "@/api/types";
import type { RouteDecision } from "@/api/generated/bff";
import type { LiveRead } from "@/lib/liveRead";

const agent = (liveRead?: LiveRead): Message =>
  ({ id: "m1", role: "agent", content: "", isStreaming: true, liveRead }) as Message;

function setup(over: { processing?: boolean; detailed?: boolean; liveRead?: LiveRead; flag?: boolean; decision?: boolean }) {
  if (over.flag !== false) window.localStorage.setItem("cortex.livePhases", "1");
  const routing = {
    about: { label: "Widget Alpha", uri: "http://x#W", confidence: 0.9 },
    action: { label: "assess", iri: "mesh:assess", confidence: 0.8, classify_called: true, candidate_count: 1 },
    handled_by: { engine_name: "e", provider: "e", endpoint_url: "u" },
  } as RouteDecision;
  useCanvasStore.setState({
    artifacts: over.decision ? [{ id: "a1", routing } as unknown as Artifact] : [],
    currentArtifactId: over.decision ? "a1" : null,
  });
  useInterviewStore.setState({
    isProcessing: over.processing ?? true,
    groundingDisplayMode: over.detailed ? "detailed" : "plain",
    messages: [agent(over.liveRead)],
  });
  return render(<HowThisWasRead />);
}
const states = (c: ParentNode) =>
  Array.from(c.querySelectorAll("[data-live-row]")).map((e) => `${e.getAttribute("data-live-row")}:${e.getAttribute("data-live-state")}`);

beforeEach(() => {
  window.localStorage.clear();
  useCanvasStore.setState({ artifacts: [], currentArtifactId: null });
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("How this was read: live rows (livePhases)", () => {
  it("flag off + processing: today's text, no live rows", () => {
    const { container } = setup({ flag: false, liveRead: { subject: { state: "started" } } });
    expect(container.textContent).toContain("Shown when the answer arrives.");
    expect(container.querySelectorAll("[data-live-row]")).toHaveLength(0);
    expect(container.textContent).not.toContain("being read");
  });

  it("flag on + processing: states, header and label", () => {
    const { container } = setup({
      liveRead: { subject: { state: "finished", label: "Widget Alpha" }, action: { state: "started" } },
    });
    expect(states(container)).toEqual(["subject:finished", "action:started", "values:none"]);
    expect(container.textContent).toContain("How this question is being read");
    expect(container.textContent).toContain("Widget Alpha");
    expect(container.textContent).toContain("choosing…");
    expect(container.textContent).not.toContain("Shown when the answer arrives.");
  });

  it("flag on + processing + nothing yet: three none rows", () => {
    const { container } = setup({});
    expect(states(container)).toEqual(["subject:none", "action:none", "values:none"]);
    expect(container.querySelector('[data-live-row="subject"]')!.textContent).toContain("not reported yet");
  });

  it("started subject says looking up", () => {
    const { container } = setup({ liveRead: { subject: { state: "started" } } });
    expect(container.querySelector('[data-live-row="subject"]')!.textContent).toContain("looking up…");
  });

  it("failed row shows its text and its reason", () => {
    const { container } = setup({ liveRead: { action: { state: "failed", text: "none fitted", reason: "No verb matched" } } });
    const a = container.querySelector('[data-live-row="action"]')!;
    expect(a.getAttribute("data-live-state")).toBe("failed");
    expect(a.textContent).toContain("none fitted");
    expect(a.textContent).toContain("No verb matched");
    expect(a.querySelector('[aria-label="failed"]')).toBeTruthy();
  });

  it("decision present + flag on: no live rows, finished header", () => {
    const { container } = setup({ decision: true, liveRead: { subject: { state: "started" } } });
    expect(container.querySelectorAll("[data-live-row]")).toHaveLength(0);
    expect(container.textContent).toContain("How this was read");
    expect(container.textContent).not.toContain("being read");
  });

  it("detailed mode draws the confidence bar; simple mode draws no number", () => {
    const liveRead: LiveRead = { subject: { state: "finished", label: "Widget Alpha", confidence: 0.9 } };
    const simple = setup({ liveRead });
    expect(simple.container.querySelector('[data-live-row="subject"] [title^="Raw confidence"]')).toBeNull();
    expect(simple.container.querySelector('[data-live-row="subject"]')!.textContent).not.toMatch(/\d/);
    cleanup();
    const detailed = setup({ liveRead, detailed: true });
    expect(detailed.container.querySelector('[data-live-row="subject"] [title^="Raw confidence"]')).toBeTruthy();
  });

  it("not processing and no decision: today's text, no live rows", () => {
    const { container } = setup({ processing: false });
    expect(container.textContent).toContain("No answer selected");
    expect(container.querySelectorAll("[data-live-row]")).toHaveLength(0);
  });
});

// @vitest-environment jsdom
/**
 * A universal-referent verb has no distance from the subject, so its `hops` is null. The trace must
 * draw the row without a hop badge: null is neither 0 nor a number to print.
 */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GraphTraceNode } from "@/api/types";
import { GraphTrace } from "./GraphTrace";

const trace = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock("@/store/useCanvasStore", () => ({ useCurrentGraphTrace: () => trace.nodes }));

afterEach(cleanup);

it("draws a row whose hops is null with no hop badge, beside one that has a distance", () => {
  const nodes: GraphTraceNode[] = [
    { uri: "urn:x:Subject", label: "Subject", role: "resolved_subject", hops: 0 },
    { uri: "urn:x:Ancestor", label: "Ancestor", role: "ancestor_class", hops: 2 },
    { uri: "urn:x:NoDistance", label: "NoDistance", role: "verb_target", via_verb: "v", hops: null },
  ];
  trace.nodes = nodes;
  const { container } = render(<GraphTrace />);
  fireEvent.click(screen.getByRole("button"));

  expect(screen.getByText("NoDistance")).toBeTruthy();
  // The one badge is the ancestor's, so the reader is drawing badges and the null row has none.
  const badges = [...container.querySelectorAll("span")]
    .map((el) => el.textContent ?? "")
    .filter((t) => /\bhops?$/.test(t));
  expect(badges).toEqual(["+2 hops"]);
});

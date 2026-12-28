import { describe, it, expect } from "vitest";
import type { StreamEvent } from "@/api/types";
import type { RouteDecision } from "@/api/generated/bff";
import { foldLiveRead, type LiveRead } from "./liveRead";

const stage = (kind: string, status: "started" | "completed" | "failed") =>
  ({ type: "pipeline_stage", kind, status }) as unknown as StreamEvent;
const err = (over: Record<string, unknown>) =>
  ({ type: "pipeline_error", message: "boom", ...over }) as unknown as StreamEvent;
const decision = (over: Record<string, unknown> = {}, action: Record<string, unknown> = {}, about: Record<string, unknown> = {}): StreamEvent =>
  ({
    type: "route_decision",
    decision: {
      about: { label: "Widget Alpha", uri: "http://x/w#Widget", confidence: 0.9, ...about },
      action: { label: "assess", iri: "mesh:assess", confidence: 0.8, classify_called: true, candidate_count: 1, ...action },
      handled_by: { engine_name: "e", provider: "e", endpoint_url: "u" },
      ...over,
    } as RouteDecision,
  }) as StreamEvent;

describe("foldLiveRead", () => {
  it("started: locating starts subject, choosing_action starts action", () => {
    expect(foldLiveRead(undefined, stage("locating", "started"))).toEqual({ subject: { state: "started" } });
    expect(foldLiveRead(undefined, stage("choosing_action", "started"))).toEqual({ action: { state: "started" } });
  });
  it("started: other kinds change nothing (same reference)", () => {
    const prev: LiveRead = {};
    for (const k of ["understanding", "retrieving", "composing", "zzz"]) {
      expect(foldLiveRead(prev, stage(k, "started"))).toBe(prev);
    }
    expect(foldLiveRead(undefined, stage("zzz", "started"))).toBeUndefined();
  });
  it("completed is ignored for locating AND choosing_action, and every other kind", () => {
    const prev: LiveRead = { subject: { state: "started" } };
    for (const k of ["locating", "choosing_action", "understanding", "retrieving", "composing"]) {
      expect(foldLiveRead(prev, stage(k, "completed"))).toBe(prev);
    }
    expect(foldLiveRead(undefined, stage("locating", "completed"))).toBeUndefined();
  });
  it("failed stage fails its row; other kinds change nothing", () => {
    expect(foldLiveRead(undefined, stage("locating", "failed"))).toEqual({ subject: { state: "failed", text: "failed" } });
    expect(foldLiveRead(undefined, stage("choosing_action", "failed"))).toEqual({ action: { state: "failed", text: "failed" } });
    const prev: LiveRead = {};
    expect(foldLiveRead(prev, stage("composing", "failed"))).toBe(prev);
  });
  it("late started does not replace started, finished or failed", () => {
    const s: LiveRead = { subject: { state: "started" }, action: { state: "finished", label: "assess" } };
    expect(foldLiveRead(s, stage("locating", "started"))).toBe(s);
    expect(foldLiveRead(s, stage("choosing_action", "started"))).toBe(s);
    const f: LiveRead = { subject: { state: "failed", text: "x" } };
    expect(foldLiveRead(f, stage("locating", "started"))).toBe(f);
  });
  it("a terminal row never changes: failed stays failed, finished stays finished", () => {
    const f: LiveRead = { subject: { state: "failed", text: "x" } };
    expect(foldLiveRead(f, stage("locating", "failed"))).toBe(f);
    expect(foldLiveRead(f, err({ kind: "locating" }))).toBe(f);
    const d: LiveRead = { subject: { state: "finished", label: "A" }, action: { state: "finished", label: "B" } };
    expect(foldLiveRead(d, stage("locating", "failed"))).toBe(d);
    expect(foldLiveRead(d, err({}))).toBe(d);
  });
  it("route_decision does not overwrite terminal rows", () => {
    const prev: LiveRead = { subject: { state: "failed", text: "x" }, action: { state: "finished", label: "B" } };
    expect(foldLiveRead(prev, decision())).toBe(prev);
  });
  it("pipeline_error with kind fails that row with message and cause", () => {
    expect(foldLiveRead(undefined, err({ kind: "locating", cause: "llm_timeout" }))).toEqual({
      subject: { state: "failed", text: "boom", reason: "llm_timeout" },
    });
    expect(foldLiveRead(undefined, err({ kind: "choosing_action", cause: "verb_unfound" }))).toEqual({
      action: { state: "failed", text: "boom", reason: "verb_unfound" },
    });
  });
  it("pipeline_error omits reason when cause is absent or empty", () => {
    expect(foldLiveRead(undefined, err({ kind: "locating" }))).toEqual({ subject: { state: "failed", text: "boom" } });
    const r = foldLiveRead(undefined, err({ kind: "locating", cause: "" }));
    expect(r?.subject).toEqual({ state: "failed", text: "boom" });
    expect(r?.subject && "reason" in r.subject).toBe(false);
  });
  it("pipeline_error with another kind changes nothing", () => {
    const prev: LiveRead = { subject: { state: "started" } };
    expect(foldLiveRead(prev, err({ kind: "retrieving" }))).toBe(prev);
  });
  it("kindless pipeline_error fails started rows only; absent rows stay absent", () => {
    const out = foldLiveRead({ subject: { state: "started" } }, err({ cause: "c" }));
    expect(out).toEqual({ subject: { state: "failed", text: "boom", reason: "c" } });
    expect(out && "action" in out).toBe(false);
    const prev: LiveRead = {};
    expect(foldLiveRead(prev, err({}))).toBe(prev);
  });
  it("route_decision finishes both rows with labels and confidence", () => {
    expect(foldLiveRead(undefined, decision())).toEqual({
      subject: { state: "finished", label: "Widget Alpha", confidence: 0.9 },
      action: { state: "finished", label: "assess", confidence: 0.8 },
    });
  });
  it("route_decision drops a non-finite confidence", () => {
    const r = foldLiveRead(undefined, decision({}, { confidence: NaN }, { confidence: undefined }))!;
    expect("confidence" in r.subject!).toBe(false);
    expect("confidence" in r.action!).toBe(false);
  });
  it("route_decision with empty labels uses the fallback labels", () => {
    const r = foldLiveRead(undefined, decision({}, { label: "" }, { label: "" }))!;
    expect(r.subject).toMatchObject({ state: "finished" });
    expect((r.subject as { label: string }).label).not.toBe("");
    expect((r.action as { label: string }).label).not.toBe("");
  });
  it("none fitted with a fallback_reason carries its presented title", () => {
    const r = foldLiveRead(undefined, decision({ fallback: true, fallback_reason: "verb_unfound" }, { label: "", iri: "" }))!;
    expect(r.action).toMatchObject({ state: "failed", text: "none fitted" });
    expect((r.action as { reason?: string }).reason).toBeTruthy();
  });
  it("none fitted without fallback_reason omits the reason", () => {
    const r = foldLiveRead(undefined, decision({ fallback: true }, { label: "", iri: "" }))!;
    expect(r.action).toEqual({ state: "failed", text: "none fitted" });
  });
  it("a fallback that still has an action label is finished", () => {
    const r = foldLiveRead(undefined, decision({ fallback: true }))!;
    expect(r.action).toMatchObject({ state: "finished", label: "assess" });
  });
  it("any other event returns prev", () => {
    const prev: LiveRead = { subject: { state: "started" } };
    expect(foldLiveRead(prev, { type: "stream_end" })).toBe(prev);
    expect(foldLiveRead(undefined, { type: "stream_end" })).toBeUndefined();
  });
});

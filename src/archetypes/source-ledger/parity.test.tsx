/**
 * ADR-0055 step 2's promise, made checkable: ZERO VISUAL CHANGE across the extraction.
 *
 * `parity.baseline.json` is not generated here — it was generated ONCE, by a throwaway script, at
 * the pre-move HEAD `e8d9aed`, before `components/ledger/SourceLedger.tsx` became a package. This file re-draws
 * every one of those same payloads through the same real dispatch path (`SemanticInterpreter`,
 * never the bare card component — the thing under test is the WIRING, registry
 * lookup included, not just the card) and diffs the HTML. A baseline this test could regenerate
 * for itself would only ever agree with whatever the code does today.
 *
 * Since 2026-11-14 `sessions/` is never committed, so a capture a seal must see is extracted into `fixtures/captures/` and committed there; this walker sees only what has been extracted.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { render, cleanup } from "@testing-library/react";
import { SemanticInterpreter } from "../../components/registry/SemanticInterpreter";
import { CAPTURE_FILES, parityComponents } from "./parityPopulation.testkit";
import baseline from "./parity.baseline.json";

afterEach(cleanup);

const SESSIONS = path.join(__dirname, "../../../fixtures/captures");
const readCapture = (f: string): unknown => JSON.parse(readFileSync(path.join(SESSIONS, f), "utf8"));

/** The population lives in `parityPopulation.testkit.ts`, shared with the raw-section seals. */
function renderFresh(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, component] of Object.entries(parityComponents(readCapture))) {
    const { container } = render(<SemanticInterpreter payload={{ components: [component] }} />);
    out[key] = container.innerHTML;
    cleanup();
  }
  return out;
}

const BASELINE = baseline as Record<string, string>;

describe("SOURCE_LEDGER parity — the package draws exactly what the pre-move card drew", () => {
  it("every baseline key renders byte-identical HTML today", () => {
    const fresh = renderFresh();
    for (const key of Object.keys(BASELINE)) {
      expect(fresh[key], `${key}: present in the baseline but not in a fresh render`).toBeDefined();
      expect(fresh[key], `${key}: HTML diverged from the pre-move baseline`).toBe(BASELINE[key]);
    }
  });

  it("the key SET matches, counted fresh — an added fixture or capture with no baseline entry is a red", () => {
    const fresh = renderFresh();
    expect(new Set(Object.keys(fresh))).toEqual(new Set(Object.keys(BASELINE)));
  });

  it("the baseline is at least the pre-move floor — 6 entries (6 fixtures, no capture)", () => {
    expect(Object.keys(BASELINE).length).toBeGreaterThanOrEqual(6);
  });
});

/**
 * THE ARRIVAL ARM. `CAPTURE_FILES` is a NAMED list, so a capture that lands later is invisible to
 * the population above — and a new capture is exactly what could falsify the fixtures' idea
 * of an ordinary ledger. This arm reads EVERY fixtures/captures/*.json and fails when one carries a
 * `projected[]` entry for SOURCE_LEDGER that `CAPTURE_FILES` does not name.
 *
 * No SOURCE_LEDGER capture exists today (no file in `fixtures/captures/` carries a `projected[]`
 * entry for it), so `CAPTURE_FILES` is empty and the day one lands this goes red until it is
 * named and baselined.
 */
describe("SOURCE_LEDGER arrival — a capture that lands is not invisible", () => {
  const files = readdirSync(SESSIONS).filter((f) => f.endsWith(".json"));
  let unparseable = 0;
  const landed: string[] = [];
  for (const f of files) {
    let data: { projected?: { archetype?: string }[] };
    try {
      data = readCapture(f) as typeof data;
    } catch {
      unparseable += 1;
      continue;
    }
    if (Array.isArray(data?.projected) && data.projected.some((p) => p?.archetype === "SOURCE_LEDGER")) {
      landed.push(f);
    }
  }

  it("fixtures/captures/ was actually scanned — the arm cannot pass on an empty directory read", () => {
    expect(files.length, "fewer than 33 fixtures/captures/*.json files scanned").toBeGreaterThanOrEqual(33);
    // Unparseable files are skipped and COUNTED, never silently absorbed.
    expect(unparseable, "unparseable fixtures/captures/*.json files").toBeLessThan(files.length);
  });

  it("every SOURCE_LEDGER capture in fixtures/captures/ is named in CAPTURE_FILES", () => {
    const unlisted = landed.filter((f) => !CAPTURE_FILES.includes(f));
    expect(
      unlisted,
      `a SOURCE_LEDGER capture landed in ${unlisted.join(", ")} — add it to CAPTURE_FILES and regenerate parity.baseline.json`,
    ).toEqual([]);
  });
});

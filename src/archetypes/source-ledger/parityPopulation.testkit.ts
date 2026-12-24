/**
 * The parity population — every component `parity.test.tsx` renders, keyed exactly as
 * `parity.baseline.json` is. Test-only.
 *
 * This kit does not read fixtures/captures/ itself: the test supplies `readCapture` (a bare
 * basename -> parsed JSON), so the kit stays free of Node builtins — `noNodeBuiltinsInTheBundle`
 * treats every non-test .ts/.tsx under src/ as shipping code.
 *
 * `CAPTURE_FILES` is empty: no file in `fixtures/captures/` carries a `projected[]` SOURCE_LEDGER
 * entry today. It is a NAMED list, so a capture that lands later is invisible to it —
 * `parity.test.tsx`'s arrival arm reads every fixtures/captures/*.json and fails when one appears
 * that this list does not name.
 */
import { LEDGER_FIXTURES } from "./fixtures";

export const CAPTURE_FILES: string[] = [];

export function parityComponents(
  readCapture: (file: string) => unknown,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const f of LEDGER_FIXTURES) {
    out[`fixture:${f.name}`] = { archetype: "SOURCE_LEDGER", ...f.component };
  }
  for (const file of CAPTURE_FILES) {
    const data = readCapture(file) as {
      projected?: { archetype?: string; payload?: Record<string, unknown> }[];
    };
    const projected = Array.isArray(data.projected) ? data.projected : [];
    const matches = projected
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.archetype === "SOURCE_LEDGER" && Array.isArray(p.payload?.rows));
    for (const { p, i } of matches) {
      out[`capture:${file}#${i}`] = p.payload as Record<string, unknown>;
    }
  }
  return out;
}

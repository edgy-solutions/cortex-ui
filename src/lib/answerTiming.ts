/**
 * WHAT THE LIVE STRIP SAYS ABOUT HOW LONG AN ANSWER IS TAKING.
 *
 * The wording and thresholds are the architect's (2026-11-27). With E = the served `expected_ms`
 * (the p90 of recorded answer times) and D = the served `deadline_ms`:
 *
 *   elapsed under E     → "normal": the stage and the elapsed time, no judgement
 *   E up to 2E          → "long":   "— longer than usual (usually under 1:50)"
 *   2E and over         → "stalled": "Still working after 5:03. Answers usually finish in under
 *                         1:50, so this one may be stuck." plus "The server stops waiting at 15:00
 *                         at the latest, or sooner if nothing moves for 5:00." (see stopsWaiting)
 *
 * "AT THE LATEST" (architect, 2026-12-02: the warning states the limit the server applies). D is the ceiling
 * for a run that keeps moving. The durable path also ends a run that stops moving: a trial answer told "15:00"
 * was ended at 9:41. That bound is the served `stall_ms` (iagent #650). Null means none applies, so the
 * sentence does not mention one; absent means an older server, so it says "may" and gives no number.
 *
 * E and D are MEASUREMENTS, so they come from the producer verbatim ("a measurement belongs to the
 * producer"). With no E served, the strip shows elapsed time only and never says "longer than
 * usual". Nothing here guesses a figure.
 *
 * "Usually under" rounds E UP to the next 10 s. E is an upper figure, so rounding it down would
 * promise an answer sooner than the producer measured: a p90 of 1:43 reads "under 1:50".
 *
 * Pure, so every threshold is tested without a stream. `useLiveStages` feeds it from lane 74's
 * `answer_timing` event (#595), and `LiveAnswerStrip` draws what it returns.
 */
import { formatClock } from "@/lib/formatDuration";

export interface ServedTiming {
  /** The producer's expected answer time, ms (p90). Null or absent: not served. */
  expectedMs?: number | null;
  /** When the server stops waiting, ms from the answer's birth. Null or absent: not served. */
  deadlineMs?: number | null;
  /** How long the run may go without movement, ms. Null: no such bound. Absent: not served. */
  stallMs?: number | null;
}

export type TimingLine =
  | { state: "normal" }
  | { state: "long"; suffix: string }
  | { state: "stalled"; sentence: string; deadline: string | null };

const served = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;

/** E as the strip says it: rounded UP to the next 10 s, in m:ss. */
export function usuallyUnder(expectedMs: number): string {
  return formatClock(Math.ceil(expectedMs / 10_000) * 10_000);
}

/** When the server gives up, from the limits it serves. Null when it serves none. */
function stopsWaiting(d: number | null | undefined, stall: number | null | undefined): string | null {
  const still = served(stall) ? `if nothing moves for ${formatClock(stall)}` : null;
  if (!served(d)) return still && `The server stops waiting ${still}.`;
  const at = `The server stops waiting at ${formatClock(d)} at the latest`;
  if (still) return `${at}, or sooner ${still}.`;
  return stall === null ? `${at}.` : `${at}, and may stop sooner if nothing moves.`;
}

export function timingLine(elapsedMs: number, timing?: ServedTiming | null): TimingLine {
  const e = timing?.expectedMs;
  if (!served(e) || elapsedMs < e) return { state: "normal" };
  const under = usuallyUnder(e);
  if (elapsedMs < 2 * e) {
    return { state: "long", suffix: `— longer than usual (usually under ${under})` };
  }
  return {
    state: "stalled",
    sentence: `Still working after ${formatClock(elapsedMs)}. Answers usually finish in under ${under}, so this one may be stuck.`,
    deadline: stopsWaiting(timing?.deadlineMs, timing?.stallMs),
  };
}

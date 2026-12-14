/**
 * The injected transport under the live settings controls. Its DEFAULT is the live one,
 * `rerunAnswer` in `src/api/client.ts` (POST /interview/stream with `rerun`), so no bootstrap step
 * can leave it unwired: until 0.4.12 the default was `null` and nothing in production set it, so
 * the controls never drew (`HowThisWasRead` gates on a transport). Tests replace it with
 * `setRerunTransport`; `null` still means "not wired" and draws nothing live.
 *
 * Search: the server has no search route, so the live transport has no `searchValues`, and a
 * search-kind setting is drawn as text with a note that only the menu settings can be changed.
 */
import type { ControlOption, RerunBody } from "@/lib/answerControls";
import { rerunAnswer } from "@/api/client";

export interface RerunTransport {
  rerun(
    body: RerunBody,
    signal: AbortSignal,
  ): Promise<
    | { kind: "end"; end: unknown } // the last stream event's data, fed to readRerunEnd
    | { kind: "refused"; status: number; body: unknown } // a pre-stream 4xx, fed to readRerunRefusal
    | { kind: "failed"; traceId: string | null; message: string }
  >;
  /** Never sends `limit`: 50 is the server's number and cortex holds none. Absent = no search route:
   *  a search-kind setting is not offered as editable. */
  searchValues?(answerId: string, param: string, q: string, after: string | null, signal: AbortSignal): Promise<unknown>; // raw {values:[{value,label}], next?}
}

/** The live transport: the re-run only. */
export const LIVE_RERUN_TRANSPORT: RerunTransport = { rerun: (body, signal) => rerunAnswer(body, signal) };

let current: RerunTransport | null = LIVE_RERUN_TRANSPORT;

export function setRerunTransport(t: RerunTransport | null): void {
  current = t;
}

export function getRerunTransport(): RerunTransport | null {
  return current;
}

/**
 * `{values, next?}` -> the page. Drops entries whose value/label are not strings, reads `next` only
 * as a non-empty string, and reads NO count or total field even if one is present.
 */
export function readSearchPage(raw: unknown): { values: ControlOption[]; next: string | null } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.values)) return null;
  const values: ControlOption[] = [];
  for (const e of r.values) {
    if (typeof e !== "object" || e === null) continue;
    const { value, label } = e as Record<string, unknown>;
    if (typeof value === "string" && typeof label === "string") values.push({ value, label });
  }
  return { values, next: typeof r.next === "string" && r.next !== "" ? r.next : null };
}

/**
 * The injected transport under the live settings controls. Its default is `null` = not wired.
 *
 * The server has built neither the `rerun` field nor the search route, and the committed OpenAPI
 * snapshot declares neither, so `src/api/client.ts` carries no call for them
 * (`client.requestSeal.test.ts`). The real implementation is a later commit, once the snapshot
 * declares the key and the route; that seal will then cover it.
 */
import type { ControlOption, RerunBody } from "@/lib/answerControls";

export interface RerunTransport {
  rerun(
    body: RerunBody,
    signal: AbortSignal,
  ): Promise<
    | { kind: "end"; end: unknown } // the last stream event's data, fed to readRerunEnd
    | { kind: "refused"; status: number; body: unknown } // a pre-stream 4xx, fed to readRerunRefusal
    | { kind: "failed"; traceId: string | null; message: string }
  >;
  /** Never sends `limit`: 50 is the server's number and cortex holds none. */
  searchValues(answerId: string, param: string, q: string, after: string | null, signal: AbortSignal): Promise<unknown>; // raw {values:[{value,label}], next?}
}

let current: RerunTransport | null = null;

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

import type { StreamEvent } from "@/api/types";
import { fallbackSubjectLabel, fallbackVerbLabel } from "@/lib/confidence";
import { presentFallbackReason } from "@/lib/routing";

/** One live row of the question being read. There is no Values row: the server reports nothing live about values. */
export type LiveRowState =
  | { state: "started" }
  | { state: "finished"; label: string; confidence?: number }
  | { state: "failed"; text: string; reason?: string };

export interface LiveRead {
  subject?: LiveRowState;
  action?: LiveRowState;
}

type Row = "subject" | "action";

const ROW_OF_KIND: Record<string, Row | undefined> = {
  locating: "subject",
  choosing_action: "action",
};

const rowOf = (kind: unknown): Row | undefined =>
  typeof kind === "string" && Object.prototype.hasOwnProperty.call(ROW_OF_KIND, kind) ? ROW_OF_KIND[kind] : undefined;

const isTerminal = (r: LiveRowState | undefined) => r?.state === "finished" || r?.state === "failed";

/** Forward only: a terminal row never changes; `started` never replaces anything present. */
function setRow(prev: LiveRead | undefined, row: Row, next: LiveRowState): LiveRead | undefined {
  const cur = prev?.[row];
  if (isTerminal(cur)) return prev;
  if (next.state === "started" && cur) return prev;
  return { ...(prev ?? {}), [row]: next };
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Returns `prev` itself (same reference) when the event changes nothing. */
export function foldLiveRead(prev: LiveRead | undefined, event: StreamEvent): LiveRead | undefined {
  switch (event.type) {
    case "pipeline_stage": {
      const row = rowOf(event.kind);
      if (!row) return prev;
      if (event.status === "started") return setRow(prev, row, { state: "started" });
      if (event.status === "failed") return setRow(prev, row, { state: "failed", text: "failed" });
      return prev; // completed: the server marks it at planning time; not believed
    }
    case "pipeline_error": {
      const failure = (): LiveRowState => ({
        state: "failed",
        text: event.message,
        ...(event.cause ? { reason: event.cause } : {}),
      });
      if (event.kind === undefined || event.kind === null) {
        let out = prev;
        for (const row of ["subject", "action"] as const) {
          if (out?.[row]?.state === "started") out = setRow(out, row, failure());
        }
        return out;
      }
      const row = rowOf(event.kind);
      return row ? setRow(prev, row, failure()) : prev;
    }
    case "route_decision": {
      const { about, action, fallback, fallback_reason } = event.decision;
      let out = setRow(prev, "subject", {
        state: "finished",
        label: about.label || fallbackSubjectLabel(about.uri),
        ...(finite(about.confidence) ? { confidence: about.confidence } : {}),
      });
      if (fallback && !action.iri && !action.label) {
        out = setRow(out, "action", {
          state: "failed",
          text: "none fitted",
          ...(fallback_reason ? { reason: presentFallbackReason(fallback_reason).title } : {}),
        });
      } else {
        out = setRow(out, "action", {
          state: "finished",
          label: action.label || fallbackVerbLabel(action.iri),
          ...(finite(action.confidence) ? { confidence: action.confidence } : {}),
        });
      }
      return out;
    }
    default:
      return prev;
  }
}

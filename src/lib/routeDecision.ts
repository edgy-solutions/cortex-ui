import type {
  RouteDecision,
  RouteDecisionAbout,
  RouteDecisionActing,
  RouteDecisionAction,
  RouteDecisionHandledBy,
} from "@/api/generated/bff";

/** What a caller of `routeDecision` names: any part of a decision, at any depth of one level. */
export type RouteDecisionInput = Partial<
  Omit<RouteDecision, "about" | "action" | "acting" | "handled_by">
> & {
  about?: Partial<RouteDecisionAbout>;
  action?: Partial<RouteDecisionAction>;
  acting?: Partial<RouteDecisionActing>;
  handled_by?: Partial<RouteDecisionHandledBy>;
};

/**
 * A whole RouteDecision, as the wire would carry it, from the parts a caller names.
 *
 * The generated type requires every field. Each one the caller leaves out takes the producer's
 * own unset value: `""` for a string, `null` where the schema allows null, `false`, `0`, `[]`.
 * `fallback_reason` stays absent unless given, because the schema sends it only on a fallback.
 *
 * For the mock stream and for test fixtures. A served record is read as served, never passed
 * through this.
 */
export function routeDecision(over: RouteDecisionInput = {}): RouteDecision {
  return {
    candidates: [],
    excluded: [],
    fallback: false,
    flags: [],
    reason_code: null,
    route_status: "",
    ...over,
    about: {
      confidence: 0,
      extracted_identifier: null,
      instance_detail: null,
      instance_identifier: "",
      instance_label: "",
      instance_match: null,
      instance_resolved: false,
      label: "",
      uri: "",
      ...over.about,
    },
    action: {
      candidate_count: 0,
      classify_called: false,
      confidence: 0,
      iri: "",
      label: "",
      owner_persona: null,
      ...over.action,
    },
    acting: { domains: [], persona: null, ...over.acting },
    handled_by: { endpoint_url: null, engine_name: "", provider: "", ...over.handled_by },
  };
}

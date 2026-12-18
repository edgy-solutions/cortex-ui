/**
 * The injected transport under the canvas settings bar (`canvasSettings` flag). Default
 * `LIVE_CANVAS_TRANSPORT`: the real calls in `src/api/client.ts` (`readCanvasSettings`,
 * `changeCanvasSetting`). The routes are PROPOSED names (17.8.1, IA sessions packet sha8 e37debc9,
 * confirmed by the architect 2026-12-05), NOT served at invincible-agent origin/master 80265a59 and NOT in
 * the committed OpenAPI snapshot; the change's path is cortex's proposal (17.8.1 names none). The flag stays
 * off until the producer serves them; with it on and no route, the read is refused and the bar draws nothing.
 * The live wiring is sealed by `src/lib/canvasTransport.live.test.tsx`, which sets no transport.
 *
 * The SERVER matches settings to cards; cortex sends one setting and its value and draws what is served.
 *
 *   GET  /me/canvases/{canvas_id}/settings   -> body B
 *   POST a change {canvas_id, setting_version, setting:{referent,kind,value}} -> 200 body B (it names no cards)
 *   409 {detail:{error:"setting_version_stale", ...B}}  (redraw from it, no second GET)
 *
 * Body B: {setting_version, settings:[{referent,kind,label,value,value_label,offered:[{value,label}],not_offered?}],
 *          cards:[{item_id,head,pending,deadline_ms,cases:[{referent,kind,applied_as,landed_on}],outcome,reason,trace_id}]}
 *
 * `cases[]`: one entry per SET setting on each card the change reaches, keyed by (referent, kind) like
 * `settings[]`. `applied_as` is parameter|filter|unaffected; `landed_on` is the card's parameter name, the
 * dimension name, or null for unaffected. A refusal is never an `applied_as` (a refused value on a parameter is
 * `applied_as:"parameter"` with the card's outcome `value_refused`). `outcome`, `pending`, `deadline_ms` and
 * `trace_id` stay per card. There is no per-card `applied_as`/`landed_on`: read `cases[]` only.
 * Lane 1, 2026-12-06 (answer to packet 1046ba9a).
 */
import { changeCanvasSetting, readCanvasSettings } from "@/api/client";

export interface OfferedValue {
  value: string;
  label: string;
}

export interface ServedSetting {
  referent: string;
  kind: string;
  label: string;
  value: string | null;
  valueLabel: string | null;
  offered: OfferedValue[];
  notOffered?: string;
}

export type AppliedAs = "parameter" | "filter" | "unaffected";

export interface ServedCase {
  referent: string;
  kind: string;
  appliedAs: AppliedAs;
  landedOn: string | null;
}

export interface ServedCard {
  itemId: string;
  head: string;
  pending: string | null;
  deadlineMs: number | null;
  cases: ServedCase[];
  outcome?: string;
  reason?: string;
  traceId: string | null;
}

export interface CanvasState {
  settingVersion: number;
  settings: ServedSetting[];
  cards: ServedCard[];
}

export interface CanvasSettingChange {
  referent: string;
  kind: string;
  value: string;
}

export interface CanvasChangeRequest {
  canvasId: string;
  settingVersion: number;
  setting: CanvasSettingChange;
}

export type CanvasReply =
  | { kind: "state"; state: CanvasState }
  | { kind: "conflict"; state: CanvasState }
  | { kind: "refused"; status: number; reason: string }
  | { kind: "failed"; message: string };

export interface CanvasTransport {
  read(canvasId: string, signal: AbortSignal): Promise<CanvasState | null>;
  change(req: CanvasChangeRequest, signal: AbortSignal): Promise<CanvasReply>;
}

/**
 * The real transport. The read draws what reads as body B; anything else, a refusal included, is `null` (nothing
 * to draw). The change reads the reply by shape (`readCanvasReply`); a call with no response at all is `failed` with its message.
 * The calls are wrapped lazily so a test that mocks the client sees its mock.
 */
export const LIVE_CANVAS_TRANSPORT: CanvasTransport = {
  read: async (canvasId, signal) => {
    const r = await readCanvasSettings(canvasId, signal);
    return readCanvasState(r.data);
  },
  change: async (req, signal) => {
    try {
      const r = await changeCanvasSetting(
        {
          canvas_id: req.canvasId,
          setting_version: req.settingVersion,
          setting: { referent: req.setting.referent, kind: req.setting.kind, value: req.setting.value },
        },
        signal,
      );
      return readCanvasReply(r.data, r.status);
    } catch (e) {
      return { kind: "failed", message: e instanceof Error && e.message ? e.message : "The change failed." };
    }
  },
};

let current: CanvasTransport | null = LIVE_CANVAS_TRANSPORT;

export function setCanvasTransport(t: CanvasTransport | null): void {
  current = t;
}

export function getCanvasTransport(): CanvasTransport | null {
  return current;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v !== "";

/** 17.8.1 item 3: anything but the two words is "unaffected"; cortex never claims a card followed when it can't tell. */
export function normalizeAppliedAs(raw: unknown): AppliedAs {
  return raw === "parameter" || raw === "filter" ? raw : "unaffected";
}

function readSetting(e: unknown): ServedSetting | null {
  if (!isRecord(e) || !nonEmpty(e.referent) || !nonEmpty(e.kind)) return null;
  const offered: OfferedValue[] = [];
  if (Array.isArray(e.offered)) {
    for (const o of e.offered) {
      if (!isRecord(o) || typeof o.value !== "string") continue;
      offered.push({ value: o.value, label: typeof o.label === "string" ? o.label : o.value });
    }
  }
  return {
    referent: e.referent,
    kind: e.kind,
    label: typeof e.label === "string" ? e.label : "",
    value: nonEmpty(e.value) ? e.value : null,
    valueLabel: nonEmpty(e.value_label) ? e.value_label : null,
    offered,
    ...(nonEmpty(e.not_offered) ? { notOffered: e.not_offered } : {}),
  };
}

function readCases(raw: unknown): ServedCase[] {
  const out: ServedCase[] = [];
  if (!Array.isArray(raw)) return out;
  const seen = new Set<string>();
  for (const e of raw) {
    if (!isRecord(e) || !nonEmpty(e.referent) || !nonEmpty(e.kind)) continue;
    const key = JSON.stringify([e.referent, e.kind]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ referent: e.referent, kind: e.kind, appliedAs: normalizeAppliedAs(e.applied_as), landedOn: nonEmpty(e.landed_on) ? e.landed_on : null });
  }
  return out;
}

function readCard(e: unknown): ServedCard | null {
  if (!isRecord(e) || !nonEmpty(e.item_id)) return null;
  return {
    itemId: e.item_id,
    head: nonEmpty(e.head) ? e.head : e.item_id,
    pending: nonEmpty(e.pending) ? e.pending : null,
    deadlineMs: typeof e.deadline_ms === "number" && Number.isFinite(e.deadline_ms) && e.deadline_ms >= 0 ? e.deadline_ms : null,
    cases: readCases(e.cases),
    ...(nonEmpty(e.outcome) ? { outcome: e.outcome } : {}),
    ...(nonEmpty(e.reason) ? { reason: e.reason } : {}),
    traceId: nonEmpty(e.trace_id) ? e.trace_id : null,
  };
}

/** Body B -> `CanvasState` (pure); `null` when it is not a record or carries no usable `setting_version`. */
export function readCanvasState(raw: unknown): CanvasState | null {
  if (!isRecord(raw)) return null;
  const v = raw.setting_version;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  const settings: ServedSetting[] = [];
  if (Array.isArray(raw.settings)) for (const e of raw.settings) { const s = readSetting(e); if (s) settings.push(s); }
  const cards: ServedCard[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.cards)) {
    for (const e of raw.cards) {
      const c = readCard(e);
      if (!c || seen.has(c.itemId)) continue;
      seen.add(c.itemId);
      cards.push(c);
    }
  }
  return { settingVersion: v, settings, cards };
}

function reasonOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (!isRecord(raw)) return "";
  const d = raw.detail;
  if (typeof d === "string") return d;
  if (isRecord(d)) for (const k of ["message", "reason", "detail"]) if (typeof d[k] === "string") return d[k] as string;
  for (const k of ["message", "reason"]) if (typeof raw[k] === "string") return raw[k] as string;
  // No sentence: the server's CODE, verbatim.
  if (isRecord(d)) for (const k of ["cause", "error"]) if (nonEmpty(d[k])) return d[k] as string;
  for (const k of ["cause", "error"]) if (nonEmpty(raw[k])) return raw[k] as string;
  return "";
}

/**
 * The wire -> `CanvasReply` (pure). The shape decides, never the status alone: a 409 body is
 * `detail.error === "setting_version_stale"` carrying body B; a 200 body is body B.
 */
export function readCanvasReply(raw: unknown, status?: number): CanvasReply {
  if (isRecord(raw) && isRecord(raw.detail) && raw.detail.error === "setting_version_stale") {
    const state = readCanvasState(raw.detail);
    if (state) return { kind: "conflict", state };
  }
  if (status === undefined || status < 400) {
    const state = readCanvasState(raw);
    if (state) return { kind: "state", state };
  }
  if (typeof status === "number" && status >= 400) return { kind: "refused", status, reason: reasonOf(raw) };
  return { kind: "failed", message: "The canvas settings response could not be read." };
}

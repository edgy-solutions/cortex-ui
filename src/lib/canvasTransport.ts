/**
 * The injected transport under the canvas settings bar (`canvasSettings` flag). Default `null` =
 * not wired. The server route does not exist yet: the names read here are PROPOSED by Lane 1
 * (step 5, packet 2026-12-05, sha8 79cb3436) and are NOT in the committed OpenAPI snapshot, so
 * `src/api/client.ts` carries no call for them. The real implementation is a later commit.
 *
 *   POST /canvases/{canvas_id}/settings   body {settings:[{referent,kind,value}], setting_version, answers:[ids]}
 *   200 {setting_version, admissions:[{answer_id, admitted, new_answer_id, deadline_ms, trace_id, outcome, reason}]}
 *   409 {detail:{error:"setting_version_stale", setting_version, settings:[...]}}
 */

export interface CanvasSetting {
  referent: string;
  kind: string;
  value: string;
}

export interface CanvasChangeRequest {
  canvasId: string;
  settings: CanvasSetting[];
  settingVersion: number;
  answerIds: string[];
}

export interface CanvasAdmissionEntry {
  answerId: string;
  admitted: boolean;
  outcome?: string;
  reason?: string;
  newAnswerId?: string;
  /** Server limit, ms from the answer's birth. `null` = the server named none. */
  deadlineMs?: number | null;
  traceId?: string | null;
}

export type CanvasAdmission =
  | { kind: "admitted"; settingVersion: number; entries: CanvasAdmissionEntry[] }
  | { kind: "conflict"; current: { settings: CanvasSetting[]; settingVersion: number } }
  | { kind: "refused"; status: number; reason: string }
  | { kind: "failed"; traceId: string | null; message: string };

export interface CanvasTransport {
  read(canvasId: string, signal: AbortSignal): Promise<{ settings: CanvasSetting[]; settingVersion: number } | null>;
  change(req: CanvasChangeRequest, signal: AbortSignal): Promise<CanvasAdmission>;
  /** Results arrive per card, in any order, after admission. `end` is fed to `readRerunEnd`. */
  onResult(cb: (r: { canvasId: string; settingVersion: number; ofAnswerId: string; end: unknown }) => void): () => void;
}

let current: CanvasTransport | null = null;

export function setCanvasTransport(t: CanvasTransport | null): void {
  current = t;
}

export function getCanvasTransport(): CanvasTransport | null {
  return current;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `[{referent,kind,value}]` -> the entries that are three non-empty-or-string fields; anything else is left out. */
export function readSettingsList(raw: unknown): CanvasSetting[] {
  if (!Array.isArray(raw)) return [];
  const out: CanvasSetting[] = [];
  for (const e of raw) {
    if (!isRecord(e)) continue;
    if (typeof e.referent === "string" && e.referent !== "" && typeof e.kind === "string" && e.kind !== "" && typeof e.value === "string") {
      out.push({ referent: e.referent, kind: e.kind, value: e.value });
    }
  }
  return out;
}

function reasonOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (!isRecord(raw)) return "";
  const d = raw.detail;
  if (typeof d === "string") return d;
  if (isRecord(d)) for (const k of ["message", "reason", "detail"]) if (typeof d[k] === "string") return d[k] as string;
  for (const k of ["message", "reason"]) if (typeof raw[k] === "string") return raw[k] as string;
  return "";
}

/**
 * The wire -> `CanvasAdmission` (pure). The shape decides, never the reason text: a 409 body is
 * `detail.error === "setting_version_stale"`; a 200 body has `admissions`. `status` is only used to
 * tell a refusal from an unreadable body.
 */
export function readCanvasAdmission(raw: unknown, status?: number): CanvasAdmission {
  if (isRecord(raw) && isRecord(raw.detail) && raw.detail.error === "setting_version_stale" && typeof raw.detail.setting_version === "number") {
    return { kind: "conflict", current: { settings: readSettingsList(raw.detail.settings), settingVersion: raw.detail.setting_version } };
  }
  if (isRecord(raw) && Array.isArray(raw.admissions) && typeof raw.setting_version === "number") {
    const entries: CanvasAdmissionEntry[] = [];
    for (const a of raw.admissions) {
      if (!isRecord(a) || typeof a.answer_id !== "string" || a.answer_id === "") continue;
      const e: CanvasAdmissionEntry = { answerId: a.answer_id, admitted: a.admitted === true };
      if (typeof a.outcome === "string" && a.outcome !== "") e.outcome = a.outcome;
      if (typeof a.reason === "string" && a.reason !== "") e.reason = a.reason;
      if (typeof a.new_answer_id === "string" && a.new_answer_id !== "") e.newAnswerId = a.new_answer_id;
      e.deadlineMs = typeof a.deadline_ms === "number" && Number.isFinite(a.deadline_ms) && a.deadline_ms >= 0 ? a.deadline_ms : null;
      e.traceId = typeof a.trace_id === "string" && a.trace_id !== "" ? a.trace_id : null;
      entries.push(e);
    }
    return { kind: "admitted", settingVersion: raw.setting_version, entries };
  }
  if (typeof status === "number" && status >= 400) return { kind: "refused", status, reason: reasonOf(raw) };
  return { kind: "failed", traceId: null, message: "The canvas settings response could not be read." };
}

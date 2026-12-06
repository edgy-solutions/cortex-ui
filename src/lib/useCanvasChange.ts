/**
 * The controller under the canvas settings bar (`canvasSettings` flag). Module state, no React.
 *
 * The SERVER matches settings to cards (17.8.1): ONE bar change is ONE transport call that names the
 * canvas, the version the bar was read at, and ONE setting with its value. It names no cards. Every
 * reply (and every re-read) is body B: the settings and, per card, what the server did with it. Cortex
 * stores the newest body, draws each slot's `head` once that answer's body is loaded, and while any card
 * is `pending` re-reads on a bounded schedule. A pending card whose wait ran out is marked expired.
 */
import { ensureBody } from "@/lib/answersPaging";
import { canvasCardKey, settingOfCase, CANVAS_WAIT_FALLBACK_MS, CANVAS_WAIT_GRACE_MS, setSettings } from "@/lib/canvasSettings";
import { getCanvasTransport, type CanvasState, type ServedSetting } from "@/lib/canvasTransport";
import { useCanvasStore } from "@/store/useCanvasStore";

const st = () => useCanvasStore.getState();

const READ_DELAYS_MS = [1000, 2000];
const READ_EVERY_MS = 4000;

const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

// ---- module state --------------------------------------------------------------------------------

/** pending answer id -> ms it was first seen at (the wait's origin). */
const firstSeen = new Map<string, number>();
/** pending answer id -> its ONE deadline timer. */
const deadlines = new Map<string, { canvasId: string; timer: ReturnType<typeof setTimeout> }>();

interface Poll {
  canvasId: string;
  idx: number;
  timer: ReturnType<typeof setTimeout> | null;
  reading: boolean;
  waitingVisible: boolean;
  stopped: boolean;
}
const polls = new Map<string, Poll>();

/** Pending answer ids of a canvas's stored state that have not expired. */
function livePending(canvasId: string): string[] {
  const s = st();
  const out: string[] = [];
  for (const c of s.canvasState[canvasId]?.cards ?? []) if (c.pending !== null && !s.canvasExpired[c.pending]) out.push(c.pending);
  return out;
}

function stopPoll(p: Poll) {
  p.stopped = true;
  if (p.timer) clearTimeout(p.timer);
  p.timer = null;
  if (polls.get(p.canvasId) === p) polls.delete(p.canvasId);
  if (polls.size === 0 && typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
}

function onVisibility() {
  if (!visible()) return;
  for (const p of [...polls.values()]) {
    if (p.waitingVisible && !p.stopped) {
      p.waitingVisible = false;
      void pollRead(p);
    }
  }
}

function schedule(p: Poll) {
  if (p.stopped) return;
  if (livePending(p.canvasId).length === 0) {
    stopPoll(p);
    return;
  }
  const delay = p.idx < READ_DELAYS_MS.length ? READ_DELAYS_MS[p.idx]! : READ_EVERY_MS;
  p.timer = setTimeout(() => {
    p.timer = null;
    if (p.stopped) return;
    if (livePending(p.canvasId).length === 0) {
      stopPoll(p);
      return;
    }
    if (!visible()) {
      p.waitingVisible = true;
      return;
    }
    void pollRead(p);
  }, delay);
}

async function pollRead(p: Poll) {
  if (p.reading || p.stopped) return;
  p.reading = true;
  const t = getCanvasTransport();
  let state: CanvasState | null = null;
  try {
    state = t ? await t.read(p.canvasId, new AbortController().signal) : null;
  } catch {
    state = null;
  }
  p.reading = false;
  if (p.stopped) return;
  if (state) applyCanvasState(p.canvasId, state);
  p.idx += 1;
  schedule(p);
}

function ensurePoll(canvasId: string) {
  if (polls.has(canvasId) || livePending(canvasId).length === 0) return;
  const p: Poll = { canvasId, idx: 0, timer: null, reading: false, waitingVisible: false, stopped: false };
  polls.set(canvasId, p);
  if (polls.size === 1 && typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  schedule(p);
}

function armDeadline(canvasId: string, pending: string, deadlineMs: number | null, now: number) {
  if (!firstSeen.has(pending)) firstSeen.set(pending, now);
  if (deadlines.has(pending)) return;
  const at = firstSeen.get(pending)! + (deadlineMs !== null ? deadlineMs + CANVAS_WAIT_GRACE_MS : CANVAS_WAIT_FALLBACK_MS);
  const timer = setTimeout(() => {
    deadlines.delete(pending);
    if (st().canvasState[canvasId]?.cards.some((c) => c.pending === pending)) st().markCanvasExpired(pending);
    const p = polls.get(canvasId);
    if (p && livePending(canvasId).length === 0) stopPoll(p);
  }, Math.max(0, at - Date.now()));
  deadlines.set(pending, { canvasId, timer });
}

// ---- the public side ------------------------------------------------------------------------------

/**
 * Take a served body. An older reply never overwrites a newer one (equal versions are accepted: cards
 * progress within a version). Each card's head is fetched, and drawn only once its body is loaded.
 */
export function applyCanvasState(canvasId: string, state: CanvasState, now: number = Date.now()): void {
  const stored = st().canvasState[canvasId];
  if (stored && stored.settingVersion > state.settingVersion) return;
  st().setCanvasState(canvasId, state);
  for (const c of state.cards) {
    const key = canvasCardKey(canvasId, c.itemId);
    if (st().canvasDrawn[key] !== c.head) {
      // A head that is the item itself is already the slot's own answer; a re-run stub would name it its own re-run.
      if (c.head !== c.itemId && !st().artifacts.some((a) => a.id === c.head)) st().addRerunStub(c.head, c.itemId);
      void ensureBody(c.head).then(() => {
        const s = st();
        if (s.bodies[c.head] !== "loaded") return;
        if (s.canvasState[canvasId]?.cards.find((x) => x.itemId === c.itemId)?.head !== c.head) return;
        s.setCanvasDrawn(key, c.head);
      });
    }
    if (c.pending !== null) armDeadline(canvasId, c.pending, c.deadlineMs, now);
  }
  ensurePoll(canvasId);
}

/** One read of the canvas's settings body. No transport: nothing. */
export async function readCanvasNow(canvasId: string): Promise<void> {
  const t = getCanvasTransport();
  if (!t) return;
  let state: CanvasState | null = null;
  try {
    state = await t.read(canvasId, new AbortController().signal);
  } catch {
    state = null;
  }
  if (state) applyCanvasState(canvasId, state);
}

/**
 * One setting change, ONE transport call, naming no cards. The setting must be one the stored body
 * serves and the value one it offers; a re-run (`rerun`) may also send the setting's current value.
 */
export async function requestCanvasChange(a: {
  canvasId: string;
  setting: { referent: string; kind: string; value: string };
  rerun?: boolean;
}): Promise<void> {
  const transport = getCanvasTransport();
  if (!transport) return;
  const stored = st().canvasState[a.canvasId];
  if (!stored) return;
  const s = stored.settings.find((x) => x.referent === a.setting.referent && x.kind === a.setting.kind);
  if (!s) return;
  const ok = s.offered.some((o) => o.value === a.setting.value) || (a.rerun === true && s.value !== null && a.setting.value === s.value);
  if (!ok) return;

  let reply: Awaited<ReturnType<typeof transport.change>>;
  try {
    reply = await transport.change(
      { canvasId: a.canvasId, settingVersion: stored.settingVersion, setting: { referent: s.referent, kind: s.kind, value: a.setting.value } },
      new AbortController().signal,
    );
  } catch (e) {
    reply = { kind: "failed", message: e instanceof Error ? e.message : "The change failed." };
  }
  if (reply.kind === "state" || reply.kind === "conflict") {
    // A stale reply carries the current body: redraw from it, no second read.
    st().setCanvasError(a.canvasId, null);
    applyCanvasState(a.canvasId, reply.state);
  } else if (reply.kind === "refused") st().setCanvasError(a.canvasId, reply.reason || "The change was refused.");
  else st().setCanvasError(a.canvasId, reply.message);
}

/**
 * 17.8.1 item 5: the "not yet applied" button sends the SAME change at the current version. The setting is the
 * first served case that is parameter or filter and names a set setting, else the first set setting in served order. Any set setting at its current value makes
 * the server run every card whose head did not run at this version, so this re-runs more than this card.
 * Nothing set: nothing sent.
 */
export async function rerunCanvasCard(canvasId: string, itemId: string): Promise<void> {
  const state = st().canvasState[canvasId];
  if (!state) return;
  const card = state.cards.find((c) => c.itemId === itemId);
  const set = setSettings(state.settings);
  let setting: ServedSetting | null = null;
  for (const cs of card?.cases ?? []) {
    if (cs.appliedAs === "unaffected") continue;
    const s = settingOfCase(cs, state.settings);
    if (s) { setting = s; break; }
  }
  setting ??= set[0] ?? null;
  if (!setting || setting.value === null) return;
  await requestCanvasChange({ canvasId, setting: { referent: setting.referent, kind: setting.kind, value: setting.value }, rerun: true });
}

function clearDeadlinesOf(canvasId: string) {
  for (const [id, d] of [...deadlines]) {
    if (d.canvasId === canvasId) {
      clearTimeout(d.timer);
      deadlines.delete(id);
    }
  }
}

/** The bar leaving: that canvas's poll and deadline timers stop. */
export function stopCanvasWork(canvasId: string): void {
  const p = polls.get(canvasId);
  if (p) stopPoll(p);
  clearDeadlinesOf(canvasId);
}

/** Test-only: stop everything, clear the module's maps. */
export function __resetCanvasChangeForTests(): void {
  for (const p of [...polls.values()]) stopPoll(p);
  for (const d of deadlines.values()) clearTimeout(d.timer);
  deadlines.clear();
  firstSeen.clear();
}

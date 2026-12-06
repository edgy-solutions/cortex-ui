import { useEffect, useMemo, useRef } from "react";
import { useCanvasStore } from "@/store/useCanvasStore";
import { canvasProgress, CANVAS_REREAD_AFTER_LAYOUT_MS, notOfferedSentence, settingKey, shownValue } from "@/lib/canvasSettings";
import type { ServedSetting } from "@/lib/canvasTransport";
import { readCanvasNow, requestCanvasChange, stopCanvasWork } from "@/lib/useCanvasChange";

/**
 * The canvas settings bar (`canvasSettings` flag): drawn from what the SERVER serves for the canvas
 * (17.8.1), never derived here. A set setting shows its value; one with no value shows "varies". A
 * change is ONE request naming ONE setting (`requestCanvasChange`); the server decides which cards follow.
 *
 * Renders nothing while no body is held or it serves no setting. The stage mounts it only for a stored
 * canvas with a canvas transport set.
 */
export function CanvasSettingsBar({
  canvasId,
  cards,
  itemIds,
}: {
  canvasId: string;
  /** The newest answer of every card the stage draws, in canvas order; `slot` is the canvas item it sits in. */
  cards: { id: string; question: string; slot: string | null }[];
  /** Every item the canvas holds now: a change to the SET re-reads once, after the layout save settles. */
  itemIds: readonly string[];
}) {
  const state = useCanvasStore((s) => s.canvasState[canvasId]);
  const expired = useCanvasStore((s) => s.canvasExpired);
  const error = useCanvasStore((s) => s.canvasError[canvasId]);

  // The body the server holds, once per mount; the poll stops when the bar leaves.
  useEffect(() => {
    void readCanvasNow(canvasId);
    return () => stopCanvasWork(canvasId);
  }, [canvasId]);

  // A card dropped or removed: the layout save is debounced, so one re-read after it settles.
  const itemsKey = useMemo(() => [...new Set(itemIds)].sort().join("\u0000"), [itemIds]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => void readCanvasNow(canvasId), CANVAS_REREAD_AFTER_LAYOUT_MS);
    return () => clearTimeout(t);
  }, [canvasId, itemsKey]);

  if (!state || state.settings.length === 0) return null;

  const nameOf = (itemId: string) => cards.find((c) => c.slot === itemId)?.question || cards.find((c) => c.id === itemId)?.question || itemId;
  const progress = canvasProgress(state.cards, expired);

  return (
    <div
      data-overlay
      data-canvas-settings-bar={canvasId}
      tabIndex={-1}
      className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[80%] rounded border border-slate-700/70 bg-slate-950/85 px-3 py-1.5 text-[11px] font-mono text-slate-300 outline-none focus:border-neon-cyan/60"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {state.settings.map((s) => (
          <BarSetting key={settingKey(s.referent, s.kind)} s={s} onChoose={(value) => void requestCanvasChange({ canvasId, setting: { referent: s.referent, kind: s.kind, value } })} />
        ))}
      </div>
      {progress.running > 0 ? (
        <p data-canvas-progress="running" className="mt-1 text-slate-400">
          {progress.settled} of {progress.of} updated
        </p>
      ) : (
        progress.of > 0 && (
          <p data-canvas-progress="done" className="mt-1 text-slate-400">
            applied to {progress.applied} of {progress.of}
            {progress.notApplied.length > 0 && (
              <span data-canvas-not-applied-names>
                {" "}
                (not applied: {progress.notApplied.map(nameOf).join("; ")})
              </span>
            )}
            {progress.notYet > 0 && <span data-canvas-not-yet> ({progress.notYet} not yet applied)</span>}
          </p>
        )
      )}
      {error && (
        <p data-canvas-error className="mt-1 text-amber-300/80">
          {error}
        </p>
      )}
    </div>
  );
}

function BarSetting({ s, onChoose }: { s: ServedSetting; onChoose: (v: string) => void }) {
  const label = s.label || s.referent;
  const key = settingKey(s.referent, s.kind);
  if (s.offered.length === 0) {
    return (
      <span data-canvas-setting={key} className="flex items-baseline gap-2">
        <span className="text-slate-500">{label}</span>
        <span data-canvas-value>{shownValue(s) || "varies"}</span>
        <span data-canvas-not-offered className="text-slate-500 italic">
          {notOfferedSentence(s.notOffered)}
        </span>
      </span>
    );
  }
  const shown = s.value ?? "";
  const known = shown === "" || s.offered.some((o) => o.value === shown);
  return (
    <label data-canvas-setting={key} className="flex items-baseline gap-2">
      <span className="text-slate-500">{label}</span>
      <select
        data-canvas-control={key}
        value={shown}
        onChange={(e) => e.target.value !== "" && onChoose(e.target.value)}
        className="bg-slate-900/60 border border-slate-700 rounded text-slate-200"
      >
        {s.value === null && (
          <option value="" disabled>
            varies
          </option>
        )}
        {!known && (
          <option value={shown} disabled>
            {shownValue(s)}
          </option>
        )}
        {s.offered.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

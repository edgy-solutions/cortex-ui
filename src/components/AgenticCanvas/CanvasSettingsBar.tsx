import { useEffect, useMemo, useRef } from "react";
import { useCanvasStore } from "@/store/useCanvasStore";
import { ensureBody } from "@/lib/answersPaging";
import {
  barOptions,
  canvasProgress,
  deriveGlobals,
  NOT_OFFERED_TEXT,
  settingKey,
  settingLabel,
  type GlobalSetting,
} from "@/lib/canvasSettings";
import { getCanvasTransport } from "@/lib/canvasTransport";
import { requestCanvasChange, resumeCanvasPolls, startCanvasResults, stopCanvasWork } from "@/lib/useCanvasChange";

/**
 * The canvas settings bar (`canvasSettings` flag): the settings that are global to a stored
 * canvas, DERIVED from what its cards declare (`deriveGlobals`), never listed. A set setting shows
 * its value; an unset one shows "varies" and takes over nothing. A change is ONE request for the
 * whole canvas (`requestCanvasChange`).
 *
 * Renders nothing while no setting is global. The stage mounts it only for a stored canvas with a
 * canvas transport set; the answers' bodies are read here, because `controls` is served on the body.
 */
export function CanvasSettingsBar({
  canvasId,
  cards,
  itemIds,
}: {
  canvasId: string;
  /** The newest answer of every card the stage draws, in canvas order; `slot` is the canvas item it sits in. */
  cards: { id: string; question: string; slot: string | null }[];
  /** Every item the canvas holds when the bar mounts: a card whose slot is not among them JOINED. */
  itemIds: readonly string[];
}) {
  const artifacts = useCanvasStore((s) => s.artifacts);
  const controls = useCanvasStore((s) => s.controls);
  const record = useCanvasStore((s) => s.canvasSettings[canvasId]);
  const run = useCanvasStore((s) => s.canvasRun[canvasId]);
  const ids = useMemo(() => cards.map((c) => c.id), [cards]);
  const idsKey = ids.join("\u0000");

  const globals = useMemo(() => {
    const byId = new Map(artifacts.map((a) => [a.id, a]));
    return deriveGlobals(ids.map((id) => ({ answerId: id, settings: byId.get(id)?.resolved_intent?.settings })));
  }, [artifacts, ids]);

  // The settings set the server holds, once per mount.
  useEffect(() => {
    const t = getCanvasTransport();
    if (!t) return;
    const ac = new AbortController();
    void t
      .read(canvasId, ac.signal)
      .then((r) => {
        if (!r || ac.signal.aborted) return;
        // A read never overwrites a change this session has already admitted.
        const cur = useCanvasStore.getState().canvasSettings[canvasId];
        if (cur && cur.latestAdmitted >= r.settingVersion) return;
        useCanvasStore.getState().setCanvasSettings(canvasId, { settings: r.settings, settingVersion: r.settingVersion });
      })
      .catch(() => {});
    return () => ac.abort();
  }, [canvasId]);

  // Results pushed by the transport, and the bounded wait for the ones that are polled.
  useEffect(() => {
    const off = startCanvasResults();
    resumeCanvasPolls(canvasId);
    return () => {
      off();
      stopCanvasWork(canvasId);
    };
  }, [canvasId]);

  // `controls` rides the body; a stub has none.
  useEffect(() => {
    for (const id of ids) void ensureBody(id);
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which cards the stage draws, for the card's own Settings (it reads "from canvas" off this).
  useEffect(() => {
    useCanvasStore.getState().setCanvasCards(canvasId, ids);
  }, [canvasId, idsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A card that JOINS a canvas with set settings is changed under them: one request, whole set, that
  // includes it. The cards already here when the bar mounted are not joiners.
  const baseline = useRef<Set<string>>(new Set(itemIds));
  const handled = useRef<Set<string>>(new Set());
  useEffect(() => {
    const set = record?.settings ?? [];
    if (set.length === 0) return;
    const joiners = cards.filter((c) => {
      if (c.slot === null || baseline.current.has(c.slot) || handled.current.has(c.slot)) return false;
      return globals.some((g) => g.members.some((m) => m.answerId === c.id) && set.some((s) => s.referent === g.referent && s.kind === g.kind));
    });
    if (joiners.length === 0) return;
    for (const c of joiners) handled.current.add(c.slot!);
    void requestCanvasChange({ canvasId, cardIds: ids });
  }, [idsKey, globals, record]); // eslint-disable-line react-hooks/exhaustive-deps

  if (globals.length === 0) return null;

  const set = record?.settings ?? [];
  const nameOf = (id: string) => cards.find((c) => c.id === id)?.question || id;
  const progress = run ? canvasProgress(run.entries, run.landed) : null;
  const running = progress !== null && progress.updated < progress.of;

  return (
    <div
      data-overlay
      data-canvas-settings-bar={canvasId}
      tabIndex={-1}
      className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[80%] rounded border border-slate-700/70 bg-slate-950/85 px-3 py-1.5 text-[11px] font-mono text-slate-300 outline-none focus:border-neon-cyan/60"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {globals.map((g) => (
          <BarSetting key={settingKey(g.referent, g.kind)} g={g} value={set.find((s) => s.referent === g.referent && s.kind === g.kind)?.value} controls={controls} onChoose={(value) => void requestCanvasChange({ canvasId, cardIds: ids, change: { referent: g.referent, kind: g.kind, value } })} />
        ))}
      </div>
      {progress && running && (
        <p data-canvas-progress="running" className="mt-1 text-slate-400">
          {progress.updated} of {progress.of} updated
        </p>
      )}
      {progress && !running && run && progress.of > 0 && (
        <p data-canvas-progress="done" className="mt-1 text-slate-400">
          applied to {progress.applied} of {progress.of}
          {progress.notApplied.length > 0 && (
            <span data-canvas-not-applied-names>
              {" "}
              (not applied: {progress.notApplied.map(nameOf).join("; ")})
            </span>
          )}
        </p>
      )}
      {run?.error && (
        <p data-canvas-error className="mt-1 text-amber-300/80">
          {run.error}
        </p>
      )}
    </div>
  );
}

function BarSetting({
  g,
  value,
  controls,
  onChoose,
}: {
  g: GlobalSetting;
  value: string | undefined;
  controls: Parameters<typeof barOptions>[1];
  onChoose: (v: string) => void;
}) {
  const label = settingLabel(g);
  const opts = barOptions(g, controls);
  const key = settingKey(g.referent, g.kind);
  if (!opts.offered) {
    return (
      <span data-canvas-setting={key} className="flex items-baseline gap-2">
        <span className="text-slate-500">{label}</span>
        <span data-canvas-value>{value ?? "varies"}</span>
        <span data-canvas-not-offered className="text-slate-500 italic">
          {NOT_OFFERED_TEXT[opts.why]}
        </span>
      </span>
    );
  }
  const shown = value === undefined ? "" : value;
  const known = shown === "" || opts.options.some((o) => o.value === shown);
  return (
    <label data-canvas-setting={key} className="flex items-baseline gap-2">
      <span className="text-slate-500">{label}</span>
      <select
        data-canvas-control={key}
        value={shown}
        onChange={(e) => e.target.value !== "" && onChoose(e.target.value)}
        className="bg-slate-900/60 border border-slate-700 rounded text-slate-200"
      >
        {shown === "" && (
          <option value="" disabled>
            varies
          </option>
        )}
        {!known && (
          <option value={shown} disabled>
            {shown}
          </option>
        )}
        {opts.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

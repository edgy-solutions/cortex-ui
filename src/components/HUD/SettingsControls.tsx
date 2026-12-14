import { useEffect, useRef, useState, type ReactNode } from "react";
import { drawAs, optionsOf, rerunAllowed, type AnswerControls, type ControlParam, type ControlOption } from "@/lib/answerControls";
import { getRerunTransport, readSearchPage } from "@/lib/rerunTransport";
import type { CanvasCardView } from "@/lib/canvasSettings";
import { requestRerun } from "@/lib/useRerun";
import { IDLE_RERUN, useCanvasStore } from "@/store/useCanvasStore";
import type { InterpretationRow } from "@/components/AgenticCanvas/InterpretationStrip";
import { BreakAtUrlSeparators } from "./BreakAtUrlSeparators";

/**
 * The live settings of ONE answer (`answerControls` flag): a control per param the server offered
 * values for, text for everything else. A change runs at once; there is no Apply button.
 *
 * Cortex sends back only values the server offered (`buildRerunBody` refuses the rest), and it
 * counts nothing: a search shows a "more..." button when the server said there is more, and never a
 * number.
 */

/** Said on a setting the server would need a search for: only the menu settings can be changed for now. */
export const MENU_ONLY_NOTE = "only the menu settings can be changed here for now";

const ROW_CLASS = "ml-[22px] text-[11px] font-mono flex flex-wrap items-baseline gap-x-2";

function asText(param: ControlParam): string {
  const v = param.value;
  const labels = Array.isArray(param.value_label) ? param.value_label : null;
  if (Array.isArray(v)) return v.map((x, i) => (typeof labels?.[i] === "string" ? (labels[i] as string) : String(x))).join(", ");
  if (typeof param.value_label === "string" && param.value_label) return param.value_label;
  return v === undefined || v === null ? "" : String(v);
}

function SearchControl({ cardId, param, shown, onChoose }: { cardId: string; param: ControlParam; shown: string; onChoose: (v: string) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState<{ values: ControlOption[]; next: string | null } | null>(null);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => () => ac.current?.abort(), []);

  const run = async (text: string, after: string | null) => {
    const t = getRerunTransport();
    if (!t?.searchValues) return;
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    try {
      const got = readSearchPage(await t.searchValues(cardId, param.name, text, after, c.signal));
      if (c.signal.aborted) return;
      setPage((prev) => (after && prev && got ? { values: [...prev.values, ...got.values], next: got.next } : got));
    } catch {
      /* a failed search leaves the list as it was */
    }
  };

  return (
    <span className="flex flex-col gap-1">
      <input
        data-search-input={param.name}
        value={q}
        placeholder={shown || "search"}
        onChange={(e) => {
          setQ(e.target.value);
          if (e.target.value !== "") void run(e.target.value, null);
          else setPage(null);
        }}
        className="bg-slate-900/60 border border-slate-700 rounded px-1 text-slate-200"
      />
      {page && (
        <ul data-search-results={param.name}>
          {page.values.map((v) => (
            <li key={v.value}>
              <button type="button" data-search-pick={v.value} onClick={() => onChoose(v.value)} className="text-left text-slate-300 hover:text-neon-cyan">
                {v.label}
              </button>
            </li>
          ))}
          {page.next !== null && (
            <li>
              <button type="button" data-search-more onClick={() => void run(q, page.next)} className="text-slate-500">
                more…
              </button>
            </li>
          )}
        </ul>
      )}
    </span>
  );
}

/** One canvas-held setting, read-only; shared by the live controls and the read-only rows so they word it alike. */
export function CanvasHeldRow({ slot, held }: { slot: string; held: CanvasCardView["fromCanvas"][string] }) {
  return (
    <div data-slot={slot} data-from-canvas="" data-from-canvas-as={held.as} className={ROW_CLASS}>
      <span className="text-slate-500">{held.label}</span>
      <span className="text-slate-300 break-normal"><BreakAtUrlSeparators text={held.valueLabel} /></span>
      <button
        type="button"
        data-from-canvas-mark
        onClick={() => (document.querySelector("[data-canvas-settings-bar]") as HTMLElement | null)?.focus()}
        className="text-neon-cyan/80 hover:text-neon-cyan"
      >
        from canvas
      </button>
    </div>
  );
}

export function SettingsControls({
  cardId,
  controls,
  rows,
  renderRow,
  canvas,
}: {
  cardId: string;
  controls: AnswerControls;
  rows: InterpretationRow[];
  renderRow: (row: InterpretationRow) => ReactNode;
  /** `canvasSettings` flag: the card is on a canvas with set settings. Absent = a single card (step 2). */
  canvas?: CanvasCardView;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const state = useCanvasStore((s) => s.rerun[cardId]) ?? IDLE_RERUN;
  const allowed = rerunAllowed(controls);
  const rowBySlot = new Map(rows.map((r) => [r.slot, r]));
  const paramNames = new Set(controls.params.map((p) => p.name));
  const leftover = rows.filter((r) => !paramNames.has(r.slot));
  const drawnNames = new Set(controls.params.filter((p) => drawAs(p).as !== "text").map((p) => p.name));

  const updating = state.status === "updating";
  const refused = state.status === "value_refused";
  // What a control shows: the value being applied while it applies, else the last value that ran,
  // else what the server served.
  const shownOf = (p: ControlParam): string => {
    if (updating && state.pending && p.name in state.pending) return state.pending[p.name]!;
    if (p.name in state.lastRan) return state.lastRan[p.name]!;
    return typeof p.value === "string" ? p.value : "";
  };
  const changed = new Set<string>();
  if (refused && state.pending) for (const p of controls.params) if (p.name in state.pending && state.pending[p.name] !== shownOf(p)) changed.add(p.name);

  const change = (name: string, v: string) => {
    const base: Record<string, string> = {};
    for (const [k, val] of Object.entries({ ...state.lastRan, ...(updating ? state.pending : {}) })) if (drawnNames.has(k)) base[k] = val;
    void requestRerun(cardId, { ...base, [name]: v });
  };

  const reasonBeside = (name: string) =>
    changed.has(name) && state.reason ? (
      <span data-refused-reason={state.reason} className="text-amber-500/70">
        {state.reason}
      </span>
    ) : null;

  const textRow = (p: ControlParam) => {
    const row = rowBySlot.get(p.name);
    if (row) return <div key={p.name}>{renderRow(row)}</div>;
    return (
      <div key={p.name} data-slot={p.name} data-slot-source={p.source || "absent"} className={ROW_CLASS}>
        <span className="text-slate-500">{p.label || p.name}</span>
        <span className="text-slate-300 break-normal"><BreakAtUrlSeparators text={asText(p)} /></span>
      </div>
    );
  };

  const controlRow = (p: ControlParam) => {
    const how = drawAs(p);
    if (allowed !== true || how.as === "text") return textRow(p);
    // No search route: a search-kind setting is shown, not offered, and says why.
    if (how.as === "search" && !getRerunTransport()?.searchValues) {
      return (
        <div key={p.name} data-slot={p.name} data-slot-source={p.source || "absent"} className={ROW_CLASS}>
          <span className="text-slate-500">{p.label || p.name}</span>
          <span className="text-slate-300 break-normal"><BreakAtUrlSeparators text={asText(p)} /></span>
          <span data-rerun-menu-only={p.name} className="text-slate-500 italic">
            {MENU_ONLY_NOTE}
          </span>
        </div>
      );
    }
    const shown = shownOf(p);
    const opts = how.as === "select" ? optionsOf(p) : [];
    const notOffered = how.as === "select" && shown !== "" && !opts.some((o) => o.value === shown);
    return (
      <div key={p.name} data-slot={p.name} data-slot-source={p.source || "absent"} className={ROW_CLASS}>
        <span className="text-slate-500">{p.label || p.name}</span>
        {how.as === "select" ? (
          <select
            data-control={p.name}
            data-not-offered={notOffered ? "" : undefined}
            value={shown}
            onChange={(e) => change(p.name, e.target.value)}
            className="bg-slate-900/60 border border-slate-700 rounded text-slate-200"
          >
            {notOffered && (
              <option value={shown} disabled data-not-offered>
                {shown} (no longer offered)
              </option>
            )}
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <>
            <span className="text-slate-300 break-normal"><BreakAtUrlSeparators text={asText(p)} /></span>
            <SearchControl
              cardId={cardId}
              param={p}
              shown={shown}
              onChoose={(v) => {
                const cur = useCanvasStore.getState().rerun[cardId] ?? IDLE_RERUN;
                useCanvasStore.getState().patchRerun(cardId, { searched: { ...cur.searched, [p.name]: [...(cur.searched[p.name] ?? []), v] } });
                change(p.name, v);
              }}
            />
          </>
        )}
        {reasonBeside(p.name)}
      </div>
    );
  };

  const fromCanvasNames = canvas ? new Set(Object.keys(canvas.fromCanvas)) : new Set<string>();
  // A canvas-held value is read-only here: no override control. Clicking the mark takes you to the bar.
  const canvasRow = (key: string) => <CanvasHeldRow key={key} slot={key} held={canvas!.fromCanvas[key]!} />;
  // A held key that is not a param name is a dimension filter: the same read-only row, after the param rows.
  const filterKeys = canvas ? Object.keys(canvas.fromCanvas).filter((k) => !paramNames.has(k)) : [];
  const own = canvas ? controls.params.filter((p) => !fromCanvasNames.has(p.name)) : controls.params;

  return (
    <>
      {allowed !== true && (
        <p data-rerun-not-allowed className="ml-[22px] text-[11px] font-mono text-slate-400">
          {allowed}
        </p>
      )}
      {canvas && controls.params.filter((p) => fromCanvasNames.has(p.name)).map((p) => canvasRow(p.name))}
      {canvas && filterKeys.map(canvasRow)}
      {canvas && (
        <button
          type="button"
          data-canvas-own-toggle
          aria-expanded={ownOpen}
          onClick={() => setOwnOpen((o) => !o)}
          className="ml-[22px] text-[11px] font-mono text-slate-500 hover:text-slate-300 text-left"
        >
          Settings
        </button>
      )}
      {(!canvas || ownOpen) && own.map(controlRow)}
      {(!canvas || ownOpen) &&
        leftover.map((r) => (
          <div key={r.slot}>{renderRow(r)}</div>
        ))}
      {canvas && ownOpen &&
        canvas.notUsed.map((label) => (
          <p key={label} data-canvas-not-used className="ml-[22px] text-[11px] font-mono text-slate-500">
            {label}: not used by this card
          </p>
        ))}
      {refused && (
        <p data-previous-settings className="ml-[22px] text-[11px] font-mono text-slate-500 italic">
          still showing the previous settings
        </p>
      )}
      {refused && state.reason && changed.size === 0 && (
        <span data-refused-reason={state.reason} className="ml-[22px] text-[11px] font-mono text-amber-500/70">
          {state.reason}
        </span>
      )}
    </>
  );
}

/** The read-only account of a card the server will not re-run from here. */
export function ReadonlyNote({ cardId }: { cardId: string }) {
  const s = useCanvasStore((st) => st.rerun[cardId]);
  if (!s || s.status !== "readonly") return null;
  return (
    <p data-rerun-readonly={s.why ?? ""} className="ml-[22px] text-[11px] font-mono text-slate-400">
      {s.why === "not_here" ? `This answer can't be changed from here${s.reason ? `. ${s.reason}` : ""}` : s.reason}
    </p>
  );
}

/** "updating…" beside the Settings title while a re-run is out. */
export function UpdatingMark({ cardId }: { cardId: string }) {
  const status = useCanvasStore((st) => st.rerun[cardId]?.status);
  if (status !== "updating") return null;
  return (
    <span data-rerun-status="updating" className="text-[10px] font-mono text-slate-500 italic">
      updating…
    </span>
  );
}

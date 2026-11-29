import { useCallback, useEffect, useRef, useState } from "react";
import { PolicyRefusalNotice } from "@/components/access/PolicyRefusalNotice";
import { ServedProvenance } from "@/archetypes/ServedProvenance";
import { ABSENT_MARK } from "@/lib/cardExport";
import { saveBlob } from "@/lib/saveBlob";
import {
  DRILL_PAGE_DEFAULT,
  drillCell,
  drillCellIsNumber,
  drillCountNote,
  drillLimit,
  drillPageParams,
  readDrillPage,
  readDrillRefusal,
  type DrillPage,
  type DrillRefusal,
  type DrillSource,
  type DrillTarget,
} from "@/lib/drillRows";

/**
 * The rows an amount was computed from: one paged table, in the order and columns the server declares,
 * and the server's own file.
 *
 * INERT. Mounted nowhere, and there is no HTTP `DrillSource` (see `src/lib/drillRows.ts`): the population
 * arm of `DrillRows.test.tsx` fails the day either stops being true.
 *
 * A refused page shows no rows: the refusal says the figures moved, and rows left under it would be read
 * as current. A refused DOWNLOAD leaves the table, whose rows were served.
 */

type State =
  | { kind: "loading" }
  | { kind: "page"; page: DrillPage }
  | { kind: "refused"; refusal: DrillRefusal }
  | { kind: "malformed"; detail: string }
  | { kind: "failed"; message: string };

interface Download {
  busy: boolean;
  refusal: DrillRefusal | null;
  failed: string | null;
}
const IDLE: Download = { busy: false, refusal: null, failed: null };

const words = (err: unknown): string => (err instanceof Error && err.message !== "" ? err.message : "no answer from the server");

function Refusal({ refusal }: { refusal: DrillRefusal }) {
  if (refusal.policy !== null) return <PolicyRefusalNotice policy={refusal.policy} />;
  return (
    <div data-drill-refusal={refusal.status} role="alert" className="flex flex-col gap-0.5 font-mono text-[10px] text-amber-400/90">
      <p>{refusal.message}</p>
      {refusal.asOf !== null && (
        <>
          <p data-drill-answer-as-of>{`The answer's figures are as of ${refusal.asOf.answer}.`}</p>
          <p data-drill-data-as-of>
            {refusal.asOf.data === null ? "The data now states no as-of." : `The data is now as of ${refusal.asOf.data}.`}
          </p>
        </>
      )}
    </div>
  );
}

const BUTTON = "rounded border border-white/10 px-2 py-0.5 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent";

export interface DrillRowsProps {
  target: DrillTarget;
  source: DrillSource;
  pageSize?: number;
}

export function DrillRows({ target, source, pageSize = DRILL_PAGE_DEFAULT }: DrillRowsProps) {
  const { drill } = target;
  const limit = drillLimit(pageSize);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [download, setDownload] = useState<Download>(IDLE);
  const [asked, setAsked] = useState(0);
  // Only the newest request may draw: a slow page must not overwrite a later one, nor another amount's rows.
  const turn = useRef(0);
  // Page turns leave a download alone; another amount does not.
  const amount = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const mine = ++turn.current;
      setAsked(offset);
      setState({ kind: "loading" });
      let next: State;
      try {
        const read = readDrillPage(await source.page(drillPageParams(drill, offset, limit)));
        next = read.ok ? { kind: "page", page: read } : { kind: "malformed", detail: read.detail };
      } catch (err) {
        const refusal = readDrillRefusal(err);
        next = refusal !== null ? { kind: "refused", refusal } : { kind: "failed", message: words(err) };
      }
      if (mine === turn.current) setState(next);
    },
    [drill, source, limit],
  );

  useEffect(() => {
    setDownload(IDLE);
    void load(0);
    return () => {
      turn.current++;
      amount.current++;
    };
  }, [load]);

  const save = async (format: string) => {
    const mine = amount.current;
    setDownload({ ...IDLE, busy: true });
    try {
      const file = await source.download({ drill, format });
      if (mine !== amount.current) return;
      saveBlob(file.blob, file.filename ?? `rows.${format}`);
      setDownload(IDLE);
    } catch (err) {
      if (mine !== amount.current) return;
      const refusal = readDrillRefusal(err);
      setDownload({ busy: false, refusal, failed: refusal === null ? words(err) : null });
    }
  };

  const page = state.kind === "page" ? state.page : null;
  const note = page === null ? null : drillCountNote(target, page);
  const last = page === null ? 0 : page.offset + page.rows.length;

  return (
    <div data-drill-rows className="glass-panel p-3 flex flex-col gap-2" onPointerDown={(e) => e.stopPropagation()}>
      <p className="font-mono text-[10px] text-slate-300">{target.path.join(" / ")}</p>
      {state.kind === "loading" && (
        <p data-drill-loading className="font-mono text-[10px] text-slate-500">
          reading the rows
        </p>
      )}
      {state.kind === "refused" && <Refusal refusal={state.refusal} />}
      {state.kind === "malformed" && (
        <p data-drill-malformed role="alert" className="font-mono text-[10px] text-amber-400/90">
          the page cannot be drawn: {state.detail}
        </p>
      )}
      {state.kind === "failed" && (
        <p data-drill-failed role="alert" className="flex items-center gap-2 font-mono text-[10px] text-amber-400/90">
          {state.message}
          <button type="button" data-drill-retry className={BUTTON} onClick={() => void load(asked)}>
            try again
          </button>
        </p>
      )}
      {page !== null && (
        <>
          <ServedProvenance text={page.provenance} />
          {note !== null && (
            <p data-drill-count-note className="font-mono text-[10px] text-amber-400/90">
              {note}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
            {/* A total the answer disagrees with is not drawn as the total. */}
            <span data-drill-range>
              {page.rows.length === 0 ? "no rows" : `rows ${page.offset + 1}–${last}${note === null ? ` of ${page.totalCount}` : ""}`}
            </span>
            <button type="button" data-drill-previous className={BUTTON} disabled={page.offset === 0} onClick={() => void load(Math.max(0, page.offset - limit))}>
              previous
            </button>
            <button type="button" data-drill-next className={BUTTON} disabled={page.rows.length === 0 || last >= page.totalCount} onClick={() => void load(last)}>
              next
            </button>
            {page.downloads.map((d) => (
              <button key={d.format} type="button" data-drill-download={d.format} className={BUTTON} disabled={download.busy} onClick={() => void save(d.format)}>
                {d.label}
              </button>
            ))}
          </div>
          {download.refusal !== null && <Refusal refusal={download.refusal} />}
          {download.failed !== null && (
            <p data-drill-download-failed role="alert" className="font-mono text-[10px] text-amber-400/90">
              {download.failed}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-[11px] text-slate-300">
              <thead>
                <tr>
                  {page.columns.map((c) => (
                    <th key={c.name} scope="col" data-drill-column={c.name} className="px-3 py-1.5 text-[10px] text-slate-500 border-b border-white/10 whitespace-nowrap">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.rows.map((row, i) => (
                  <tr key={page.offset + i} data-drill-row={page.offset + i}>
                    {page.columns.map((c) => {
                      const cell = drillCell(row, c.name);
                      return (
                        <td key={c.name} className={`px-3 py-1.5 border-b border-white/5 whitespace-nowrap ${drillCellIsNumber(row, c.name) ? "text-right" : ""}`}>
                          {cell ?? <span className="text-rose-300/80 italic">{ABSENT_MARK}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

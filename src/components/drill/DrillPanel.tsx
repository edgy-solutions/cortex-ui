import { useMemo, useState } from "react";
import { downloadDrillRows, fetchDrillPage } from "@/api/client";
import { rowCountText } from "@/lib/amountKeys";
import { readDownloadLimit, readDrillTargets, readDrillUnavailable, type DrillSource, type DrillTarget } from "@/lib/drillRows";
import { readRefusalEnvelope } from "@/lib/refusalEnvelope";
import { DrillRows } from "./DrillRows";

/**
 * The amounts of one answer whose rows can be opened, in the order served, and the rows of the one chosen.
 *
 * Drawn only when the server served a target: no target, no panel. An answer whose rows cannot be opened
 * says so with the reason served (`drill_unavailable`), and the served download limit is stated beside the
 * choice (both #625). A key drawn here is left out of the raw section by `drillKeysDrawn`. Nothing is asked of the server until
 * someone picks an amount. The served token stays in memory; the list carries positions, never the value.
 */
const SOURCE: DrillSource = {
  page: (params) => fetchDrillPage(params),
  download: (params) => downloadDrillRows(params),
};

const idOf = (t: DrillTarget): string => JSON.stringify([t.path, t.drill]);
const optionText = (t: DrillTarget): string => t.path.join(" / ") + (t.rowCount === null ? "" : ` · ${rowCountText(t.rowCount)}`);

export function DrillPanel({ component }: { component: unknown }) {
  const targets = useMemo(() => (readRefusalEnvelope(component) ? [] : readDrillTargets(component)), [component]);
  const [chosen, setChosen] = useState<string | null>(null);
  const unavailable = readRefusalEnvelope(component) ? null : readDrillUnavailable(component);
  const why = unavailable !== null && (
    <p data-drill-unavailable={unavailable} className="mt-1 font-mono text-[10px] text-slate-400">
      The server says rows can't be opened here: {unavailable}
    </p>
  );
  if (targets.length === 0) return why || null;
  const most = readDownloadLimit(component);
  const at = targets.findIndex((t) => idOf(t) === chosen);
  return (
    <div data-drill-panel={targets.length} className="mt-1 flex flex-col gap-1" onPointerDown={(e) => e.stopPropagation()}>
      <label className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
        Open the rows under
        <select
          data-drill-choose
          className="min-w-0 max-w-full rounded border border-white/10 bg-slate-900 px-2 py-0.5 text-slate-200"
          value={at === -1 ? "" : String(at)}
          onChange={(e) => setChosen(e.target.value === "" ? null : idOf(targets[Number(e.target.value)]))}
        >
          <option value="">an amount</option>
          {targets.map((t, i) => (
            <option key={i} value={i}>
              {optionText(t)}
            </option>
          ))}
        </select>
      </label>
      {most !== null && (
        <p data-drill-download-limit={most} className="font-mono text-[10px] text-slate-500">
          A download holds at most {most.toLocaleString("en-US")} rows.
        </p>
      )}
      {why}
      {at !== -1 && <DrillRows target={targets[at]} source={SOURCE} />}
    </div>
  );
}

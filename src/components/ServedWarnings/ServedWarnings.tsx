import { AlertTriangle } from "lucide-react";
import type { WarningsRead } from "@/lib/servedWarnings";

/**
 * The warnings carried by a list of choices, drawn above them and above any decision.
 *
 * Never collapsed, never truncated, never by colour alone. The heading counts what was served and
 * does not claim it is every warning there is: the source reads one section of each module.
 */
const among = (labels: string[], choices: number): string => (labels.length === choices ? "" : ` on ${labels.join(", ")}`);

/** The choices the list does not speak for. A warning on one choice says nothing about another. */
function Unanswered({ read: { notAsked, noneListed, choices } }: { read: WarningsRead }) {
  return (
    <>
      {notAsked.length > 0 && <p data-warnings-not-asked>Warnings were not asked for{among(notAsked, choices)}.</p>}
      {noneListed.length > 0 && (
        <p data-warnings-none-listed>
          Warnings: the source that was read lists none{among(noneListed, choices)}. That does not say none apply.
        </p>
      )}
    </>
  );
}

export function ServedWarnings({ read }: { read: WarningsRead | null }) {
  if (read === null) return null;
  const { warnings, unreadable, choices } = read;
  if (warnings.length === 0 && unreadable === 0) {
    return (
      <div className="rounded border border-slate-600/60 px-3 py-2 text-xs text-slate-300" data-served-warnings="0">
        <Unanswered read={read} />
      </div>
    );
  }
  return (
    <div role="alert" className="rounded-md border-2 border-red-500 bg-red-950/60 p-4" data-served-warnings={warnings.length}>
      {warnings.length > 0 && (
        <>
          <h4 className="mb-2 flex items-center gap-2 text-base font-bold uppercase tracking-wide text-red-100">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-400" aria-hidden />
            {warnings.length === 1 ? "1 warning" : `${warnings.length} warnings`}
          </h4>
          <ul className="flex flex-col gap-3">
            {warnings.map((w, i) => (
              <li key={i} className="border-l-4 border-red-500 pl-3" data-served-warning>
                {/* The label is the warning's place in its OWN module, so two modules can each have a
                    "warning 1". The module is on the same line, or the two read as one warning repeated. */}
                <p className="break-words text-xs text-red-200" data-warning-heading>
                  {w.label !== null && (
                    <>
                      <span className="font-semibold" data-warning-label>{w.label}</span>
                      {", "}
                    </>
                  )}
                  <span className="break-all font-mono" data-warning-source>{w.dmc ?? "source module not stated"}</span>
                </p>
                <p className="whitespace-pre-wrap break-words text-base font-semibold leading-snug text-white" data-warning-text>
                  {w.text}
                </p>
                {w.on.length < choices && (
                  <p className="text-xs text-red-200" data-warning-on>
                    On: {w.on.join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {unreadable > 0 && (
        <p className="mt-2 text-sm font-semibold text-amber-300" data-warnings-unreadable={unreadable}>
          {unreadable === 1 ? "1 warning entry" : `${unreadable} warning entries`} could not be read. Read the source before deciding.
        </p>
      )}
      <div className="mt-2 text-xs text-red-200 empty:hidden">
        <Unanswered read={read} />
      </div>
    </div>
  );
}

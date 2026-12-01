/**
 * The sentences an engine filled from its own answer, drawn as served under the card they restate.
 *
 * Producer: `fin_variance_drivers` (invincible-agent #591): `explanations: [{id, text, filled_from}]` and
 * `explanations_withheld: [{id, reason}]`, both absent when the row declares no template. A sentence is a
 * restatement of the figures and never a cause, so it is labelled a suggestion; a person writes the cause.
 *
 * VERBATIM: the text is not parsed, reformatted or re-filled. A withheld one is named with its served
 * reason. Draws nothing when neither key carries a list with entries.
 */
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

interface Sentence {
  text: string;
  filledFrom: [string, string][];
}

function read(explanations: unknown, withheld: unknown): { sentences: Sentence[]; reasons: string[]; unreadable: number } {
  const sentences: Sentence[] = [];
  const reasons: string[] = [];
  let unreadable = 0;
  for (const e of list(explanations)) {
    const t = isRec(e) ? text(e.text) : null;
    if (t === null) {
      unreadable += 1;
      continue;
    }
    const from = isRec(e) && isRec(e.filled_from) ? Object.entries(e.filled_from) : [];
    sentences.push({ text: t, filledFrom: from.filter((p): p is [string, string] => typeof p[1] === "string") });
  }
  for (const w of list(withheld)) {
    const r = isRec(w) ? text(w.reason) : null;
    if (r === null) unreadable += 1;
    else reasons.push(r);
  }
  return { sentences, reasons, unreadable };
}

export function ServedExplanations({ explanations, withheld }: { explanations: unknown; withheld: unknown }) {
  const { sentences, reasons, unreadable } = read(explanations, withheld);
  if (sentences.length + reasons.length + unreadable === 0) return null;
  return (
    <div
      data-served-explanations={sentences.length}
      className="mt-2 flex flex-col gap-1 rounded border border-white/10 bg-white/[.03] px-3 py-2"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {sentences.map((s, i) => (
        <div key={i}>
          <p className="font-mono text-[9px] uppercase tracking-widest text-slate-500">
            Suggested sentence · restates the figures above, not a cause
          </p>
          <p data-suggested-sentence className="text-sm text-slate-200">
            {s.text}
          </p>
          {s.filledFrom.length > 0 && (
            <details className="font-mono text-[9px] text-slate-500">
              <summary className="cursor-pointer">filled from</summary>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 tabular-nums" data-filled-from>
                {s.filledFrom.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt>{k}</dt>
                    <dd className="text-slate-400">{v}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </div>
      ))}
      {reasons.map((r, i) => (
        <p key={i} data-sentence-withheld className="font-mono text-[10px] text-slate-400">
          Suggested sentence not written: {r}
        </p>
      ))}
      {unreadable > 0 && (
        <p data-sentence-unreadable={unreadable} className="font-mono text-[10px] text-amber-400/80">
          {unreadable} served {unreadable === 1 ? "sentence" : "sentences"} could not be read
        </p>
      )}
    </div>
  );
}

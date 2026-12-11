/**
 * "Example questions" — the list the server serves at `GET /example_questions` (#754), drawn in the ask panel
 * under its own heading, separate from the measures (architect 2026-12-08). Cortex lists nothing of its own,
 * never filters by cells, and never groups or labels by a domain it holds: the rows are drawn in served order.
 *
 * An example is typed text that goes through routing: Ask sends the QUESTION through the ordinary question send
 * (`sendText`), never its declared verb. The verb rides only as a data attribute, for the reader of the DOM.
 */
import { useState, type ReactNode } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { fetchExampleQuestions } from "@/api/client";
import { invalidText, isReadFailure } from "@/lib/askableMeasures";
import type { ExampleRow, ExamplesRead } from "@/lib/exampleQuestions";
import type { SendCell } from "@/lib/sendReadiness";
import { signInAttr } from "@/auth/authGate";

/** Sends typed text through the ordinary question send. Returns what sendMessage returns. */
export type SendText = (text: string) => boolean | { notSent: string };

export function ExampleQuestionsSection({
  ownerSub,
  cell,
  onClose,
  sendText,
}: {
  ownerSub: string | null;
  cell: SendCell | undefined;
  onClose: () => void;
  sendText: SendText;
}) {
  const q = useQuery({
    queryKey: ["example-questions", ownerSub, cell?.active_persona ?? null, cell?.active_domains ?? null],
    queryFn: () => fetchExampleQuestions(cell),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <section data-examples-section className="mb-3">
      <h3 className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Example questions</h3>
      <Body q={q} onClose={onClose} sendText={sendText} />
    </section>
  );
}

function Body({ q, onClose, sendText }: { q: UseQueryResult<ExamplesRead | null>; onClose: () => void; sendText: SendText }) {
  const msg = (state: string, text: string, extra?: ReactNode) => (
    <div data-examples-state={state} className="text-slate-400 text-xs">
      {text}
      {extra}
    </div>
  );
  if (q.isPending) return msg("loading", "Loading example questions…");
  const d = q.data ?? null;
  const retry = (
    <button type="button" data-examples-retry onClick={() => void q.refetch()} className="ml-2 text-neon-cyan hover:underline">
      Retry
    </button>
  );
  if (q.isError || d === null) return msg("unreachable", "Can't load the example questions.", retry);
  if (d.kind === "unreadable") return msg("unreadable", "The example questions came back in a shape cortex can't read.");
  if (d.kind === "refused") {
    return (
      <div data-examples-state="refused" data-examples-refusal-code={d.refusal.code ?? ""} {...signInAttr(d.refusal.reason)} className="text-amber-400 text-xs">
        {d.refusal.reason}
      </div>
    );
  }
  const footer = d.invalid.length > 0 && (
    <ul data-examples-invalid className="mt-2 text-[11px] text-slate-500 space-y-0.5">
      {d.invalid.map((e, i) => (
        <li key={i} data-examples-invalid-reason={e.reason}>
          {invalidText(e)}
        </li>
      ))}
    </ul>
  );
  // `composed: false` means NOTHING was read (`gateway.py`, /example_questions); it never means "none".
  if (d.kind === "not-composed") {
    return (
      <>
        {msg("not-composed", "The example questions could not be read.", retry)}
        {footer}
      </>
    );
  }
  const n = d.unreadableRows;
  const unreadable = n > 0 && (
    <div data-examples-unreadable-rows={n} className="mt-2 text-[11px] text-amber-400">
      {`${n} ${n === 1 ? "example came" : "examples came"} back unreadable and ${n === 1 ? "is" : "are"} not shown.`}
    </div>
  );
  if (d.rows.length === 0) {
    return (
      <>
        {d.invalid.length > 0
          ? msg(
              "partly-read",
              d.invalid.some(isReadFailure)
                ? "Some example questions could not be read, and the rest has nothing for your access."
                : "Some example questions were left out, and the rest has nothing for your access.",
              retry,
            )
          : msg("empty", "No example questions are declared for your access.")}
        {footer}
        {unreadable}
      </>
    );
  }
  return (
    <div data-examples-state="ready">
      <ul className="space-y-1.5">
        {d.rows.map((r, i) => (
          <Example key={`${r.verb}-${i}`} row={r} onClose={onClose} sendText={sendText} />
        ))}
      </ul>
      {footer}
      {unreadable}
    </div>
  );
}

function Example({ row, onClose, sendText }: { row: ExampleRow; onClose: () => void; sendText: SendText }) {
  const [notSent, setNotSent] = useState<string | null>(null);
  return (
    <li data-example-row data-verb={row.verb} data-engine={row.engine ?? ""} className="flex flex-wrap items-start gap-x-2">
      <span data-example-question className="flex-1 text-xs text-slate-200">
        {row.question}
      </span>
      <button
        type="button"
        data-example-ask
        onClick={() => {
          // Typed text through the ordinary send, so it is routed like anything a person types. A refusal to
          // send is said here and the panel stays open; a send that went closes it.
          const r = sendText(row.question);
          if (r === true) onClose();
          else if (r !== false) setNotSent(r.notSent);
        }}
        className="flex-shrink-0 text-xs text-neon-cyan hover:underline"
      >
        Ask
      </button>
      {notSent !== null && (
        <div data-example-notsent className="basis-full text-[11px] text-amber-400">
          {notSent}
        </div>
      )}
    </li>
  );
}

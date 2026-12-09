import type { ApprovalTaskPayload } from "./ApprovalTaskCard";
import type { TaskAct } from "./useTaskAct";
import { NO_DECLARATION_SERVED, taskStateWord, verbLabel } from "@/lib/taskDeclaration";
import { PolicyRefusalNotice } from "@/components/access/PolicyRefusalNotice";
import { useHumanTaskStore } from "@/store/useHumanTaskStore";
import { isFeatureEnabled } from "@/lib/featureFlags";

/**
 * The parts of an APPROVAL_TASK card that say what the decision path did or will not do, shared by
 * the generic card and the promotion review card so both say it the same way. Moved here from
 * `ApprovalTaskCard` unchanged; the comments explain each state's precedence and honesty rule.
 */

/** No declaration was served and no refusal has taught the card a corrected menu: nothing to offer (architect 2026-10-30). */
function noDeclaration(a: TaskAct): boolean {
  return !a.decl && !a.corrected;
}

/** True when the card must draw `TaskActBlocked` instead of its verbs. */
export function isActBlocked(a: TaskAct): boolean {
  return a.settled || Boolean(a.contradiction) || (a.declared && Boolean(a.decl) && a.decl!.accepts.length === 0) || !a.declared || Boolean(a.done) || noDeclaration(a);
}

/** The states in which no verb is offered: settled before this mount, contradiction, declared-no-verbs, undeclared, done. */
export function TaskActBlocked({ task, a }: { task: ApprovalTaskPayload; a: TaskAct }) {
  const { contradiction, declared, decl, done, settled } = a;
  return (
    <>
      {settled && !done ? (
        /*
         * SETTLED BEFORE THIS CARD WAS OPENED, and it takes precedence over every arm below: none of them offers a
         * verb either, and what the reader needs is what was decided. Names the decision when this page holds it.
         */
        <div className="text-[11px] font-mono uppercase tracking-widest text-slate-400" role="status" data-task-settled={task.task_state}>
          Decided: {taskStateWord(task.task_state, task.decision)}
        </div>
      ) : contradiction ? (
        /*
         * THE AUDIENCE AND THE KIND DISAGREE, AND THE MENU CONFIRMS THE AUDIENCE SIDE IS A REAL
         * SPECIES. Takes precedence over every other state below — the declared-no-verbs block,
         * the undeclared-kind block, a corrected menu, even a completed `done` — because none of
         * those render once this one is showing: no button here ever reaches `act()`, so `done`
         * cannot become true for this contradiction in the first place.
         */
        <div
          className="rounded border border-red-500/30 bg-red-500/5 px-3 py-2.5"
          role="alert"
          data-kind-contradiction
        >
          <p className="text-[11px] font-mono uppercase tracking-widest text-red-400/90">
            audience and kind disagree
          </p>
          <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
            This task's audience is for{" "}
            <span className="font-mono text-slate-300">{contradiction.audienceKind}</span> but the
            task says it is <span className="font-mono text-slate-300">{contradiction.taskKind}</span>.
            No decision is offered: deciding would record a{" "}
            <span className="font-mono text-slate-300">{contradiction.taskKind}</span> decision on
            a <span className="font-mono text-slate-300">{contradiction.audienceKind}</span>{" "}
            question.
          </p>
        </div>
      ) : declared && decl && decl.accepts.length === 0 ? (
        /*
         * DECLARED, AND TAKES NOTHING. A different fact from an undeclared species, and the
         * reason `declared` is read rather than inferred from an empty list: one says the mesh
         * has no such species, the other says this species is not decided on this surface. Same
         * distinction as absent-versus-refused, and the same justification — different repairs.
         */
        <div
          className="rounded border border-slate-600/40 bg-slate-500/5 px-3 py-2.5"
          data-declared-no-verbs
        >
          <p className="text-[11px] font-mono uppercase tracking-widest text-slate-400">
            no decision here
          </p>
          <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
            <span className="font-mono text-slate-300">{task.kind}</span> is declared and accepts
            no decisions on this surface.
          </p>
        </div>
      ) : !declared ? (
        /*
         * NO VERBS, AND THE REASON NAMED. Not a disabled button: a greyed Approve still says
         * "this is an approval, you merely cannot do it right now", which is a claim about the
         * species. Nothing here knows what decisions this kind accepts, so it offers none and
         * says which kind it could not place.
         *
         * The task is still READ in full above — title, summary, who asked. Reading is safe;
         * only deciding needs a declaration.
         */
        <div
          className="rounded border border-amber-500/30 bg-amber-500/5 px-3 py-2.5"
          role="alert"
          data-undeclared-kind={task.kind}
        >
          <p className="text-[11px] font-mono uppercase tracking-widest text-amber-400/90">
            unknown species here
          </p>
          <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
            Nothing has declared what <span className="font-mono text-slate-300">{task.kind}</span>{" "}
            tasks accept, so no decision is offered. Acting on a guess would archive a record of
            a judgement this card cannot justify.
          </p>
          {noDeclaration(a) && (
            <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-slate-500" data-no-declaration>
              {NO_DECLARATION_SERVED}
            </p>
          )}
        </div>
      ) : done ? (
        /**
         * HONEST ON SUCCESS. The verb reads as itself ONLY when the workflow actually resumed —
         * otherwise this says so, with `data-act-outcome` carrying which: a record that landed
         * but did not move the workflow on is a different fact from one that did, and the bare
         * verb would claim the resume regardless.
         */
        <div
          className="text-[11px] font-mono uppercase tracking-widest text-neon-green"
          role="status"
          data-act-outcome={done.sentence !== undefined ? "stage" : done.resumed ? "resumed" : "recorded"}
        >
          {done.sentence ?? (done.resumed ? verbLabel(done.decision) : `Recorded: ${verbLabel(done.decision)} — workflow not resumed`)}
        </div>
      ) : noDeclaration(a) ? (
        /* FAIL CLOSED. Registered kind, but no declaration served: the old seed verbs were a hard-coded case. */
        <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500" data-no-declaration>
          {NO_DECLARATION_SERVED}
        </p>
      ) : null}
      <CaseFailedNotice taskId={task.task_id} />
    </>
  );
}

/*
 * A FAILED CASE KEEPS ITS CARD AND SHOWS THE FAILURE (architect via Chris, 2026-12-08). The decided-case sweep marks
 * the row when its case reads stage `failed`; the card says so, and names the failed instance's workflow when the case
 * names one. No reason is shown: the case payload carries none, and none is invented. Behind `caseFailures`.
 */
export function CaseFailedNotice({ taskId }: { taskId: string }) {
  const failure = useHumanTaskStore((s) => s.tasks.find((t) => t.taskId === taskId && t.status !== "pending" && t.caseFailure)?.caseFailure);
  if (!isFeatureEnabled("caseFailures") || !failure) return null;
  return (
    <div className="rounded border border-red-500/30 bg-red-500/5 px-3 py-2" role="status" data-case-failed>
      <p className="text-[10px] font-mono uppercase tracking-widest text-red-400/90">this task's case failed</p>
      {typeof failure.workflow === "string" && failure.workflow !== "" && (
        <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
          failed in <span className="font-mono text-slate-300">{failure.workflow}</span>
        </p>
      )}
    </div>
  );
}

/** A corrected menu and an inline refusal, drawn above the verbs. */
export function TaskActNotices({ a }: { a: TaskAct }) {
  const { corrected, refusal } = a;
  const queueError = useHumanTaskStore((s) => s.queueError);
  return (
    <>
      {/*
        THE TASK LIST COULD NOT BE READ, so this card may be stale (architect via Chris, 2026-12-07: "the bounded
        queue read with a visible failure"). A task decided elsewhere leaves the canvas at the next good read;
        while reads fail, the card that is still here says it may already be decided, beside the buttons the
        person is about to press. The buttons stay: the server re-checks every act and refuses a decided task.
      */}
      {queueError !== null && (
        <div
          className="rounded border border-amber-500/30 bg-amber-500/5 px-3 py-2"
          role="status"
          data-queue-stale
        >
          <p className="text-[10px] font-mono uppercase tracking-widest text-amber-400/90">
            task list not refreshed — this may already be decided
          </p>
          <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">{queueError}</p>
        </div>
      )}
      {/*
        THE BUTTONS CHANGED UNDER THE READER'S HAND, so the card says why. A menu that
        silently rearranged itself after a press is worse than the refusal it is reporting:
        the reader would not know whether their decision landed, and the second press would
        be made blind.
      */}
      {corrected && (
        <div
          className="rounded border border-amber-500/30 bg-amber-500/5 px-3 py-2"
          role="alert"
          data-decision-corrected
        >
          <p className="text-[10px] font-mono uppercase tracking-widest text-amber-400/90">
            that decision was refused — nothing was recorded
          </p>
          <p className="mt-1 text-[11px] text-slate-400 leading-relaxed">
            {corrected.message} These are the decisions this task accepts.
          </p>
        </div>
      )}
      {/*
        A 422 NAMING NO MENU — see `act()`. Inline, not a toast, and the buttons and the
        typed reason below are untouched: the person corrects and retries deliberately, and
        nothing here retries on their behalf.
      */}
      {refusal && (
        <div
          className="rounded border border-red-500/30 bg-red-500/5 px-3 py-2"
          role="alert"
          data-act-refusal
        >
          <p className="text-[11px] text-slate-300 leading-relaxed">{refusal.message}</p>
          {refusal.code && (
            <p className="mt-1 text-[10px] font-mono uppercase tracking-widest text-red-400/70">
              {refusal.code}
            </p>
          )}
          {refusal.policy && (
            <div className="mt-2">
              <PolicyRefusalNotice policy={refusal.policy} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

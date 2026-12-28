import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Target,
  Compass,
  Cog,
  ChevronRight,
  ExternalLink,
  AlertTriangle,
  Layers,
  Crown,
  SlidersHorizontal,
} from "lucide-react";
import { useCanvasStore, useCurrentArtifact, useCurrentRouting } from "@/store/useCanvasStore";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { getRerunTransport } from "@/lib/rerunTransport";
import type { CanvasCardView } from "@/lib/canvasSettings";
import { CanvasHeldRow, ReadonlyNote, SettingsControls, UpdatingMark } from "./SettingsControls";
import { useCanvasCardView } from "@/lib/useCanvasCardView";
import { useInterviewStore } from "@/store/useInterviewStore";
import { ConfidenceBar } from "./ConfidenceBar";
import { fallbackVerbLabel, fallbackSubjectLabel } from "@/lib/confidence";
import {
  presentFallbackReason,
  readSubjectCandidates,
  type RouteSeverity,
  type SubjectCandidate,
} from "@/lib/routing";
import { slotSourceWords, rowSource } from "@/lib/slotSourceWords";
import { interpretationRows, rowName, rowValue } from "@/components/AgenticCanvas/InterpretationStrip";
import type { Artifact } from "@/api/types";
import type { LiveRead, LiveRowState } from "@/lib/liveRead";
import { BreakAtUrlSeparators } from "./BreakAtUrlSeparators";

/**
 * HowThisWasRead — the read-only account of how the question was understood.
 *
 *   SUBJECT   ← /resolve subject (+ the candidate pool, "Considered", in its expansion)
 *   ACTION    ← /classify_predicate verb (+ who was acting, who handled it, in its expansion)
 *   SETTINGS  ← the SAME rows the answer card's strip reads (`interpretationRows`), each with
 *               where its value came from (`resolved_intent.bound_slot_sources`)
 *
 * Architect's governing principle: surface what the pipeline did; never synthesize or soften.
 * Reasons and source tokens are the server's own, drawn verbatim. Confidence bars are drawn in
 * details mode only; in simple mode no number or bar appears anywhere on the panel.
 *
 * Replaces the Routing card and the concepts list (architect ruling 2026-12-04).
 */
export function HowThisWasRead() {
  const artifact = useCurrentArtifact();
  const decision = useCurrentRouting();
  const detailed = useInterviewStore((s) => s.groundingDisplayMode) === "detailed";
  const isProcessing = useInterviewStore((s) => s.isProcessing);
  const liveRead = useInterviewStore((s) => s.messages.filter((m) => m.role === "agent").at(-1)?.liveRead);
  // `answerControls`: this answer re-ran another, so Subject and Action were carried, not chosen again.
  const carried = useCanvasStore((s) => (artifact && isFeatureEnabled("answerControls") ? s.rerunOf[artifact.id] : undefined)) !== undefined;

  if (!decision && isProcessing && isFeatureEnabled("livePhases")) {
    return <LivePanel liveRead={liveRead} detailed={detailed} />;
  }

  if (!decision) {
    return (
      <div className="glass-panel-sm p-3">
        <PanelHeader />
        <p className="text-xs text-slate-600 italic font-mono">
          {isProcessing
            ? "Shown when the answer arrives."
            : "No answer selected. Ask a question to see how it was read."}
        </p>
      </div>
    );
  }

  const ri = (artifact?.resolved_intent ?? null) as Record<string, unknown> | null;
  const noVerbReason =
    ri && typeof ri.no_verb_reason === "string" && ri.no_verb_reason
      ? ri.no_verb_reason
      : null;
  // A reason counts only when it is a non-empty string: 0.4.96 serves `no_verb_reason: ""` on
  // every ROUTED answer (perf's capture of 2026-12-04), so presence alone would draw a routed
  // answer as "none fitted".
  const noAction =
    (decision.fallback && !decision.action.iri && !decision.action.label) || noVerbReason !== null;
  // The server's reason, verbatim: its own string, else the presented title of its own
  // fallback reason. Nothing else is ever offered here.
  const noActionReason =
    noVerbReason ??
    (decision.fallback_reason ? presentFallbackReason(decision.fallback_reason).title : null);

  const rows = artifact ? interpretationRows(artifact) : [];
  const pool = readSubjectCandidates(decision.candidates);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="glass-panel-sm p-3 space-y-3"
    >
      <PanelHeader />

      {/* FALLBACK, VISUALLY LOUD. The structured fallback_reason the supervisor captured, colored
          by severity. Rendered only when a fallback actually happened. */}
      {decision.fallback && decision.fallback_reason && (
        <FallbackBanner reason={decision.fallback_reason} />
      )}

      <RoutingRow
        icon={<Compass className="w-3.5 h-3.5 text-neon-blue/80" />}
        slotLabel="Subject"
        carried={carried}
        primary={decision.about.label || fallbackSubjectLabel(decision.about.uri)}
        details={
          <div className="space-y-1">
            <DetailLine k="URI" v={decision.about.uri} />
            {decision.about.instance_resolved && decision.about.instance_identifier && (
              <DetailLine
                k="Instance"
                v={decision.about.instance_identifier}
                hint="(matched named entity, not just class)"
              />
            )}
            {/* LOSERS FIRST-CLASS. The winner AND what it beat, rendered only when captured. */}
            {pool.length > 0 && (
              <CandidatePool
                candidates={pool}
                winnerUri={decision.about.uri}
                winnerConfidence={decision.about.confidence}
                showScores={detailed}
              />
            )}
          </div>
        }
      >
        {detailed && <ConfidenceBar value={decision.about.confidence} />}
      </RoutingRow>

      <RoutingRow
        icon={<ChevronRight className="w-3.5 h-3.5 text-neon-cyan/80" />}
        slotLabel="Action"
        carried={carried}
        primary={
          noAction
            ? "none fitted"
            : decision.action.label || fallbackVerbLabel(decision.action.iri)
        }
        details={
          <div className="space-y-1">
            {noAction ? (
              noActionReason && <DetailLine k="Why" v={noActionReason} />
            ) : (
              <>
                <DetailLine k="Verb" v={decision.action.iri} />
                <DetailLine
                  k="Candidates"
                  v={String(decision.action.candidate_count)}
                  hint={
                    decision.action.candidate_count === 1
                      ? "(N=1 — Contract A confirmed by LLM)"
                      : "(LLM picked from constrained enum)"
                  }
                />
                <DetailLine
                  k="Classify called"
                  v={decision.action.classify_called ? "yes" : "no"}
                  hint={
                    decision.action.classify_called
                      ? undefined
                      : "(WARN: Contract A property — fit was not confirmed by LLM)"
                  }
                />
                {decision.action.owner_persona && (
                  <DetailLine
                    k="Verb owned by"
                    v={decision.action.owner_persona}
                    hint={
                      decision.acting?.persona &&
                      decision.acting.persona !== decision.action.owner_persona
                        ? `(the persona that owns this verb. You asked as ${decision.acting.persona}; a caller may run a verb another persona owns, ADR-0009)`
                        : "(the persona that owns this verb, ADR-0009)"
                    }
                  />
                )}
              </>
            )}
            {/* ACTING PERSONA — the caller persona/domain this decision was computed under. THE
                ONLY PERSONA CHIP; the verb owner is the "Verb owned by" line above. */}
            {decision.acting?.persona && (
              <div
                data-routing-persona={decision.acting.persona}
                className="flex items-center gap-1.5 pt-1"
                title="The persona you asked as (the picker selection). The persona that owns the chosen verb is the 'Verb owned by' line; the two can differ by design (ADR-0009)."
              >
                <span className="text-[9px] font-mono text-slate-600 uppercase tracking-wider">
                  Acting as
                </span>
                <span className="text-[10px] font-mono text-neon-cyan/90 px-1.5 py-0.5 rounded border border-neon-cyan/30 bg-neon-cyan/5">
                  {decision.acting.persona}
                  {decision.acting.domains && decision.acting.domains.length > 0
                    ? ` · ${decision.acting.domains.join(", ")}`
                    : ""}
                </span>
              </div>
            )}
            <div className="flex items-center gap-1.5 pt-1">
              <Cog className="w-3 h-3 text-neon-purple/80" />
              <span className="text-[9px] font-mono text-slate-600 uppercase tracking-wider">
                Handled by
              </span>
            </div>
            <DetailLine k="Engine" v={decision.handled_by.engine_name} />
            <DetailLine k="Provider" v={decision.handled_by.provider} />
            {decision.handled_by.endpoint_url && (
              <DetailLine k="Endpoint" v={decision.handled_by.endpoint_url} hint="" />
            )}
          </div>
        }
      >
        {detailed && !noAction && <ConfidenceBar value={decision.action.confidence} />}
      </RoutingRow>

      {noAction && noActionReason && (
        <p data-no-verb-reason className="ml-[22px] text-[11px] font-mono text-slate-400">
          {noActionReason}
        </p>
      )}

      <SettingsSection rows={rows} artifact={artifact} />
    </motion.div>
  );
}

/**
 * LivePanel — `livePhases`: the rows of the question still being read, from the live events of the
 * running turn. Replaced whole by the finished panel when the stored answer arrives; never merged.
 */
function LivePanel({ liveRead, detailed }: { liveRead: LiveRead | undefined; detailed: boolean }) {
  return (
    <div className="glass-panel-sm p-3 space-y-2">
      <PanelHeader title="How this question is being read" />
      <LiveRow slot="subject" name="Subject" startedText="looking up…" row={liveRead?.subject} detailed={detailed} />
      <LiveRow slot="action" name="Action" startedText="choosing…" row={liveRead?.action} detailed={detailed} />
      <LiveRow slot="values" name="Values" startedText="" row={undefined} detailed={detailed} />
    </div>
  );
}

const GLYPH = {
  none: ["○", "not reported yet"],
  started: ["●", "started"],
  finished: ["✓", "finished"],
  failed: ["✕", "failed"],
} as const;

function LiveRow({ slot, name, startedText, row, detailed }: { slot: string; name: string; startedText: string; row: LiveRowState | undefined; detailed: boolean }) {
  const state = row?.state ?? "none";
  const [glyph, glyphLabel] = GLYPH[state];
  return (
    <div data-live-row={slot} data-live-state={state} className="font-mono text-xs">
      <div className="flex items-baseline gap-2">
        <span aria-label={glyphLabel} className="text-slate-500">{glyph}</span>
        <span className="text-[10px] uppercase tracking-widest text-slate-500">{name}</span>
        {row?.state === "started" && <span className="text-slate-400 italic">{startedText}</span>}
        {row?.state === "finished" && <span className="text-slate-200">{row.label}</span>}
        {row?.state === "failed" && <span className="text-slate-200">{row.text}</span>}
        {!row && <span className="text-slate-600 italic">not reported yet</span>}
      </div>
      {row?.state === "finished" && detailed && row.confidence !== undefined && <ConfidenceBar value={row.confidence} />}
      {row?.state === "failed" && row.reason && <p className="text-slate-500 pl-5">{row.reason}</p>}
    </div>
  );
}

function PanelHeader({ title = "How this was read" }: { title?: string } = {}) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <Target className="w-3.5 h-3.5 text-neon-cyan/70" />
      <span className="text-[10px] font-mono uppercase tracking-widest text-slate-500">
        {title}
      </span>
    </div>
  );
}

/**
 * SETTINGS — one line per row of `interpretationRows`, the SAME reader as the answer card's
 * strip, so the two cannot disagree about which slots exist. Values go through the strip's own
 * `slotValue`; the slot name is as served (no labels are served yet).
 */
function SettingsSection({
  rows,
  artifact,
}: {
  rows: ReturnType<typeof interpretationRows>;
  artifact: Artifact | null;
}) {
  const cardId = artifact?.id ?? "";
  const controls = useCanvasStore((s) => s.controls[cardId]);
  const status = useCanvasStore((s) => s.rerun[cardId]?.status);
  // Live controls only when the flag is on, a transport is wired, the server served `controls` for this
  // answer, and the server has not said it can't be re-run from here. Otherwise: the read-only rows.
  const live = isFeatureEnabled("answerControls") && getRerunTransport() !== null && controls !== undefined;
  const useControls = live && status !== "readonly";
  const canvas = useCanvasCardView(cardId);
  return (
    <div data-settings className="space-y-1">
      <div className="flex items-center gap-2">
        <SlidersHorizontal className="w-3.5 h-3.5 text-neon-blue/70" />
        <span className="text-[9px] font-mono uppercase tracking-widest text-slate-500">
          Settings
        </span>
        {live && <UpdatingMark cardId={cardId} />}
      </div>
      {live && status === "readonly" && <ReadonlyNote cardId={cardId} />}
      {useControls ? (
        <SettingsControls cardId={cardId} controls={controls!} rows={rows} canvas={canvas} renderRow={(row) => <SettingsRow row={row} artifact={artifact} />} />
      ) : (
        <ReadOnlyRows rows={rows} artifact={artifact} canvas={canvas} />
      )}
    </div>
  );
}

/** The read-only rows: recorded rows, with a canvas-held slot replaced by the bar's value (keyed by the server's landed_on). */
function ReadOnlyRows({ rows, artifact, canvas }: { rows: ReturnType<typeof interpretationRows>; artifact: Artifact | null; canvas: CanvasCardView | undefined }) {
  const held = canvas ? Object.keys(canvas.fromCanvas) : [];
  const recorded = rows.filter((r) => !held.includes(r.slot));
  if (recorded.length === 0 && held.length === 0) {
    return (
      <p className="ml-[22px] text-[11px] font-mono text-slate-600 italic">
        No settings recorded for this answer.
      </p>
    );
  }
  return (
    <>
      {held.map((k) => <CanvasHeldRow key={k} slot={k} held={canvas!.fromCanvas[k]!} />)}
      {recorded.map((row) => <SettingsRow key={row.slot} row={row} artifact={artifact} />)}
      {canvas?.notUsed.map((label) => (
        <p key={label} data-canvas-not-used className="ml-[22px] text-[11px] font-mono text-slate-500">
          {label}: not used by this card
        </p>
      ))}
    </>
  );
}

function SettingsRow({ row, artifact }: { row: ReturnType<typeof interpretationRows>[number]; artifact: Artifact | null }) {
  const raw = rowSource(artifact?.resolved_intent, row);
  const words = slotSourceWords(raw);
  return (
    <div
      key={row.slot}
      data-slot={row.slot}
      data-slot-source={typeof raw === "string" && raw !== "" ? raw : "absent"}
      data-slot-refused={row.used ? undefined : ""}
      className="ml-[22px] text-[11px] font-mono flex flex-wrap items-baseline gap-x-2"
    >
      <span className="text-slate-500">{rowName(row)}</span>
      {row.used ? (
        <>
          <span className="text-slate-300 break-normal">
            <BreakAtUrlSeparators text={rowValue(row)} />
          </span>
          {words ? (
            <span data-slot-source-text className="text-slate-500 italic">
              {words.text}
            </span>
          ) : (
            <span data-slot-source-text className="text-slate-600 italic">
              source not recorded
            </span>
          )}
        </>
      ) : (
        <>
          {row.spoken ? (
            <span className="text-amber-300/70">{`"${row.spoken}"`}</span>
          ) : null}
          {/* The strip's own word for this row, so the two surfaces never word it differently. */}
          <span className="text-amber-300/70 uppercase tracking-wider">not used</span>
          {row.refusedReason ? (
            <span className="text-amber-500/70" data-refused-reason={row.refusedReason}>
              {row.refusedReason}
            </span>
          ) : null}
        </>
      )}
    </div>
  );
}

interface RoutingRowProps {
  icon: React.ReactNode;
  slotLabel: string;
  /** `answerControls`: drawn after the primary when this row was carried from the answer it re-ran. */
  carried?: boolean;
  primary: string;
  details: React.ReactNode;
  children?: React.ReactNode; // confidence bar slot (optional)
}

/**
 * One row of the panel. The row itself shows the
 * human-readable primary value; click to expand for the URI / provenance
 * details. The architect's "click any line → expansion shows URI +
 * reasoning" pattern. Expansion is local state, not global, so opening
 * one row doesn't leak into another query's panel.
 */
function RoutingRow({ icon, slotLabel, carried, primary, details, children }: RoutingRowProps) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full text-left group"
      >
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-[9px] font-mono uppercase tracking-widest text-slate-500 w-[68px]">
            {slotLabel}
          </span>
          <span className="text-xs text-slate-300 font-mono flex-1 truncate group-hover:text-neon-cyan transition-colors">
            {primary}
            {carried && (
              <span data-carried className="ml-2 text-slate-500 italic">
                – not chosen again: same question
              </span>
            )}
          </span>
          <motion.span
            animate={{ rotate: expanded ? 90 : 0 }}
            transition={{ duration: 0.2 }}
          >
            <ChevronRight className="w-3 h-3 text-slate-600 group-hover:text-neon-cyan" />
          </motion.span>
        </div>
      </button>
      {children && <div className="mt-1.5 ml-[88px]">{children}</div>}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            {/* Details panel indented just past the row's slot label
                (icon ~14px + gap 8px = ~22px), so the values sit
                visually grouped with their section title (ABOUT /
                ACTION / HANDLED BY) but get nearly the full card
                width for long URIs and URNs to read naturally.
                Earlier ml-[88px] squeezed long values into a narrow
                right-side column under the primary text. */}
            <div className="mt-2 ml-[22px] p-2 rounded-md bg-slate-900/40 border border-slate-800/50">
              {details}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Severity → Tailwind classes for the fallback banner. alarm (infra
 *  outage) is red; warn (a real "no" the user may act on) is amber; info
 *  is a muted slate. Kept as a lookup so the three tones read at a glance. */
const SEVERITY_STYLES: Record<
  RouteSeverity,
  { border: string; bg: string; text: string; icon: string }
> = {
  alarm: {
    border: "border-red-500/40",
    bg: "bg-red-500/10",
    text: "text-red-300",
    icon: "text-red-400",
  },
  warn: {
    border: "border-amber-500/40",
    bg: "bg-amber-500/10",
    text: "text-amber-300",
    icon: "text-amber-400",
  },
  info: {
    border: "border-slate-600/40",
    bg: "bg-slate-700/20",
    text: "text-slate-300",
    icon: "text-slate-400",
  },
};

/**
 * FallbackBanner — surfaces WHY routing didn't reach a specialist, loud
 * and honest. The reason is the structured fallback_reason (Part 0); the
 * presentation (title + actionable detail + severity) comes from the one
 * source of truth in lib/routing. This is where instance_not_found and
 * domain_scope_excluded become visible to the user instead of hiding in
 * logs — the whole point of the visualizer arriving after those fixes.
 */
function FallbackBanner({ reason }: { reason: string }) {
  const { title, detail, severity } = presentFallbackReason(reason);
  const s = SEVERITY_STYLES[severity];
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={`rounded-md border ${s.border} ${s.bg} p-2.5`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className={`w-3.5 h-3.5 mt-0.5 flex-shrink-0 ${s.icon}`} />
        <div className="space-y-1">
          <div className={`text-[11px] font-mono font-semibold uppercase tracking-wider ${s.text}`}>
            {title}
          </div>
          <p className="text-[11px] font-mono leading-relaxed text-slate-400">
            {detail}
          </p>
          {/* The raw reason token, for the auditability path — the
              structured value the supervisor actually emitted. */}
          <div className="text-[9px] font-mono text-slate-600 uppercase tracking-widest pt-0.5">
            {reason}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * CandidatePool — the resolver's candidate pool rendered losers-first-
 * class: winner AND the candidates it beat, each with its score. Sorted
 * by score descending; the winner (uri === the resolved subject) wears a
 * crown; losers are muted but fully visible with their scores. This is
 * the contest, not just the outcome — the glance the PROV-contamination
 * diagnosis lived on ("the winner was prov#Bundle at 0.66").
 */
function CandidatePool({
  candidates,
  winnerUri,
  winnerConfidence,
  showScores = true,
}: {
  candidates: SubjectCandidate[];
  winnerUri: string;
  /** The winner's LLM CONFIDENCE (routing.about.confidence). The pool
   *  `score`s are Weaviate RECALL — a different axis. The winner won on
   *  confidence, not recall, so its row shows confidence; showing its
   *  recall (which can be the pool's lowest) reads as a broken pick. */
  winnerConfidence?: number;
  /** Scores are numbers; simple mode draws none. */
  showScores?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sorted = [...candidates].sort(
    (a, b) => (b.score ?? 0) - (a.score ?? 0),
  );
  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full text-left group"
      >
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-neon-blue/60" />
          <span className="text-[9px] font-mono uppercase tracking-widest text-slate-500 w-[68px]">
            Considered
          </span>
          <span className="text-xs text-slate-400 font-mono flex-1 group-hover:text-neon-cyan transition-colors">
            {sorted.length} candidate{sorted.length === 1 ? "" : "s"}
          </span>
          <motion.span
            animate={{ rotate: expanded ? 90 : 0 }}
            transition={{ duration: 0.2 }}
          >
            <ChevronRight className="w-3 h-3 text-slate-600 group-hover:text-neon-cyan" />
          </motion.span>
        </div>
      </button>
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-2 ml-[22px] p-2 rounded-md bg-slate-900/40 border border-slate-800/50 space-y-1.5">
              {sorted.map((c, i) => {
                const isWinner = c.uri === winnerUri;
                return (
                  <div key={`${c.uri}-${i}`} className="flex items-center gap-2">
                    {isWinner ? (
                      <Crown className="w-3 h-3 text-neon-cyan flex-shrink-0" />
                    ) : (
                      <span className="w-3 flex-shrink-0" />
                    )}
                    <span
                      className={`text-[11px] font-mono flex-1 truncate ${
                        isWinner ? "text-neon-cyan" : "text-slate-400"
                      }`}
                      title={c.uri}
                    >
                      {c.label || _labelFromUri(c.uri)}
                    </span>
                    {isWinner ? (
                      showScores && typeof winnerConfidence === "number" && (
                        <span className="text-[10px] font-mono tabular-nums text-neon-cyan/90">
                          <span className="mr-1 text-[8px] uppercase tracking-wider opacity-70">
                            conf
                          </span>
                          {winnerConfidence.toFixed(2)}
                        </span>
                      )
                    ) : (
                      showScores && typeof c.score === "number" && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-500">
                          <span className="mr-1 text-[8px] uppercase tracking-wider opacity-60">
                            recall
                          </span>
                          {c.score.toFixed(2)}
                        </span>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Last path segment / fragment of a URI as a readable fallback label. */
function _labelFromUri(uri: string): string {
  if (!uri) return "(unknown)";
  const frag = uri.split(/[#/]/).filter(Boolean).pop();
  return frag || uri;
}

function DetailLine({
  k,
  v,
  hint,
}: {
  k: string;
  v: string;
  hint?: string;
}) {
  // Stacked layout: label on its own line above the value. Previously
  // label + value lived on the same row with the label taking a fixed
  // 68px left column, which left long URIs/URNs/endpoint URLs only
  // ~150px of right-side width — they wrapped aggressively and looked
  // squashed against the right edge. Stacking gives the value the full
  // card width and the wrapped URL reads left-to-right naturally.
  return (
    <div className="space-y-0.5">
      <div className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">
        {k}
      </div>
      <div className="flex items-start gap-2">
        <span className="text-[11px] font-mono text-slate-300 flex-1 break-normal">
          <BreakAtUrlSeparators text={v} />
          {hint && (
            <span className="ml-1 text-[10px] text-slate-500 italic">{hint}</span>
          )}
        </span>
        {v.startsWith("http") && (
          <a
            href={v}
            target="_blank"
            rel="noreferrer"
            className="text-slate-600 hover:text-neon-cyan flex-shrink-0 mt-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    </div>
  );
}

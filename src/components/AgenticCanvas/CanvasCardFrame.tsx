import type { ReactNode } from "react";
import type { Artifact } from "@/api/types";
import { cardPhase, noResultSentence, normalizeOutcome, settingOfCase, shownValue } from "@/lib/canvasSettings";
import type { ServedSetting } from "@/lib/canvasTransport";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { rerunCanvasCard } from "@/lib/useCanvasChange";
import { useCanvasStore } from "@/store/useCanvasStore";
import { AttemptFailed } from "./AttemptFailed";

/**
 * A card's state under a canvas change (`canvasSettings` flag), drawn from the card entry the SERVER
 * served for its slot (17.8.1 item 7):
 *
 *  - running: the old figures stay, dimmed, "updating to <pair>".
 *  - finished + value_refused: the previous figures are HIDDEN (not mounted); the refusal sentence and the
 *    canvas value, marked "not applied to this card".
 *  - finished + measure_refused: the previous figures stay, dimmed, with "not applied", the value they were
 *    computed with, and the reason.
 *  - finished + failed, or a pending answer whose wait ran out: the ordinary failure card.
 *  - not_applied: the figures, "not yet applied" and a Re-run button.
 *
 * Flag off, no canvas or item, no served body, or no entry for the item: not so much as a wrapper.
 */
export function CanvasCardFrame({ canvasId, itemId, artifact, children }: { canvasId?: string; itemId?: string; artifact: Artifact; children: ReactNode }) {
  const state = useCanvasStore((s) => (canvasId ? s.canvasState[canvasId] : undefined));
  const expired = useCanvasStore((s) => s.canvasExpired);
  const flagOn = isFeatureEnabled("canvasSettings");
  const c = flagOn && canvasId && itemId && state ? state.cards.find((x) => x.itemId === itemId) : undefined;
  if (!c || !canvasId || !itemId || !state) return <>{children}</>;

  // One entry per parameter/filter case that landed somewhere and names a set setting, in served order.
  const landed: { landedOn: string; setting: ServedSetting }[] = [];
  for (const cs of c.cases) {
    if (cs.appliedAs === "unaffected" || cs.landedOn === null) continue;
    const setting = settingOfCase(cs, state.settings);
    if (setting) landed.push({ landedOn: cs.landedOn, setting });
  }
  const pairOf = (setting: ServedSetting): string => `${setting.label || setting.referent}: ${shownValue(setting)}`;
  const phase = cardPhase(c);

  if (phase === "running" && c.pending !== null && expired[c.pending]) return failed(artifact, noResultSentence(c.deadlineMs), c.traceId);
  if (phase === "running") {
    return (
      <div data-canvas-card-status="running">
        <div className="opacity-50 transition-opacity">{children}</div>
        {landed.length === 0 ? (
          <p data-canvas-updating className="mt-1 text-[10px] font-mono italic text-slate-500">
            updating
          </p>
        ) : (
          landed.map((l) => (
            <p key={l.landedOn} data-canvas-updating data-canvas-case={l.landedOn} className="mt-1 text-[10px] font-mono italic text-slate-500">
              {`updating to ${pairOf(l.setting)}`}
            </p>
          ))
        )}
      </div>
    );
  }
  if (phase === "finished") {
    const outcome = normalizeOutcome(c.outcome);
    if (outcome === "applied") return <>{children}</>;
    if (outcome === "failed") return failed(artifact, c.reason, c.traceId);
    if (outcome === "value_refused") {
      return (
        <div data-canvas-card-status="value_refused" className="space-y-1 text-[11px] font-mono">
          {c.reason ? (
            <p data-canvas-refusal className="text-amber-300/90">
              {c.reason}
            </p>
          ) : null}
          {landed.length === 0 ? (
            <p data-canvas-not-applied className="text-slate-400">
              not applied to this card
            </p>
          ) : (
            landed.map((l) => (
              <p key={l.landedOn} data-canvas-not-applied data-canvas-case={l.landedOn} className="text-slate-400">
                {`${pairOf(l.setting)} (not applied to this card)`}
              </p>
            ))
          )}
        </div>
      );
    }
    return (
      <div data-canvas-card-status="measure_refused">
        <div className="opacity-50 transition-opacity">{children}</div>
        <div data-canvas-not-applied className="mt-1 text-[11px] font-mono text-amber-300/80">
          <p>not applied</p>
          {landed.map((l) => (
            <p key={l.landedOn} data-canvas-case={l.landedOn}>
              {l.setting.label || l.setting.referent}: computed with {computedWith(artifact, l.landedOn) ?? "its own value"}
            </p>
          ))}
          {c.reason ? <p data-canvas-reason>{c.reason}</p> : null}
        </div>
      </div>
    );
  }
  if (phase === "not_applied") {
    return (
      <div data-canvas-card-status="not_applied">
        {children}
        <p data-canvas-not-yet className="mt-1 text-[11px] font-mono text-slate-400">
          not yet applied
        </p>
        <button type="button" data-canvas-rerun onClick={() => void rerunCanvasCard(canvasId, itemId)} className="mt-1 text-[11px] font-mono text-neon-cyan/80 hover:text-neon-cyan">
          Re-run
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

/** The value the drawn answer was computed with, for the setting the server says it landed on. */
function computedWith(artifact: Artifact, landedOn: string): string | undefined {
  const own = artifact.resolved_intent?.settings?.[landedOn] as { value?: unknown; value_label?: unknown } | undefined;
  if (typeof own?.value_label === "string" && own.value_label !== "") return own.value_label;
  return typeof own?.value === "string" ? own.value : undefined;
}

function failed(artifact: Artifact, reason: string | undefined, traceId: string | null) {
  return (
    <div data-canvas-card-status="failed" className="mt-2">
      <AttemptFailed artifact={{ ...artifact, status: "failed" }} />
      {reason ? <p data-canvas-failed-reason className="font-mono text-[11px] text-slate-300">{reason}</p> : null}
      {traceId ? <p data-canvas-trace className="font-mono text-[10px] text-slate-400">trace {traceId}</p> : null}
    </div>
  );
}

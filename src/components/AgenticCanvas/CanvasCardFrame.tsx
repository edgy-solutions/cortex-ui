import type { ReactNode } from "react";
import type { Artifact } from "@/api/types";
import { canvasCardKey } from "@/lib/canvasSettings";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { useCanvasStore } from "@/store/useCanvasStore";
import { AttemptFailed } from "./AttemptFailed";

/**
 * A card's state under a canvas change (`canvasSettings` flag), around its result.
 *
 *  - updating: the old figures stay, dimmed, "updating to <value label>".
 *  - value_refused: the previous figures are HIDDEN (not mounted); the refusal sentence and the
 *    canvas value, marked "not applied to this card".
 *  - measure_refused: the previous figures stay, dimmed, with "not applied", the value they were
 *    computed with, and the reason.
 *  - failed: the ordinary failure card with its trace id; no figures.
 *
 * Flag off, no canvas, or a card with no state: not so much as a wrapper.
 */
export function CanvasCardFrame({ canvasId, artifact, children }: { canvasId?: string; artifact: Artifact; children: ReactNode }) {
  const state = useCanvasStore((s) => (canvasId ? s.canvasCard[canvasCardKey(canvasId, artifact.id)] : undefined));
  if (!canvasId || !state || !isFeatureEnabled("canvasSettings")) return <>{children}</>;
  const shown = state.shown;
  const to = shown.map((x) => x.valueLabel).join(", ");

  if (state.status === "value_refused") {
    return (
      <div data-canvas-card-status="value_refused" className="space-y-1 text-[11px] font-mono">
        {state.reason ? (
          <p data-canvas-refusal className="text-amber-300/90">
            {state.reason}
          </p>
        ) : null}
        {shown.map((x) => (
          <p key={x.label} data-canvas-not-applied className="text-slate-400">
            {x.label}: {x.valueLabel} (not applied to this card)
          </p>
        ))}
        {shown.length === 0 && (
          <p data-canvas-not-applied className="text-slate-400">
            not applied to this card
          </p>
        )}
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <div data-canvas-card-status="failed" className="mt-2">
        <AttemptFailed artifact={{ ...artifact, status: "failed" }} />
        {state.reason ? <p data-canvas-failed-reason className="font-mono text-[11px] text-slate-300">{state.reason}</p> : null}
        {state.traceId ? <p data-canvas-trace className="font-mono text-[10px] text-slate-400">trace {state.traceId}</p> : null}
      </div>
    );
  }
  const dim = state.status === "updating" || state.status === "measure_refused";
  return (
    <div data-canvas-card-status={state.status}>
      <div className={dim ? "opacity-50 transition-opacity" : undefined}>{children}</div>
      {state.status === "updating" && (
        <p data-canvas-updating className="mt-1 text-[10px] font-mono italic text-slate-500">
          updating to {to}
        </p>
      )}
      {state.status === "measure_refused" && (
        <div data-canvas-not-applied className="mt-1 text-[11px] font-mono text-amber-300/80">
          <p>not applied</p>
          {shown.map((x) => (
            <p key={x.label}>
              {x.label}: computed with {x.computedWith ?? "its own value"}
            </p>
          ))}
          {state.reason ? <p data-canvas-reason>{state.reason}</p> : null}
        </div>
      )}
      {state.status === "readonly" && state.reason ? (
        <p data-canvas-readonly className="mt-1 text-[11px] font-mono text-slate-400">
          {state.reason}
        </p>
      ) : null}
    </div>
  );
}

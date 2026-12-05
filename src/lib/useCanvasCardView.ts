/**
 * What a card shows of its canvas's set settings (`canvasSettings` flag): the values it holds
 * read-only, and the set settings it does not declare. `undefined` off the canvas, with the flag
 * off, with no canvas transport, or when the canvas has no set setting that is global: the card
 * is then a single card (step 2) and shows no "from canvas" mark.
 */
import { useMemo } from "react";
import { canvasCardView, deriveGlobals, type CanvasCardView } from "@/lib/canvasSettings";
import { getCanvasTransport } from "@/lib/canvasTransport";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";

export function useCanvasCardView(cardId: string): CanvasCardView | undefined {
  const view = useStageStore((s) => s.view);
  const ids = useCanvasStore((s) => s.canvasCards[view]);
  const record = useCanvasStore((s) => s.canvasSettings[view]);
  const artifacts = useCanvasStore((s) => s.artifacts);
  const controls = useCanvasStore((s) => s.controls);
  const on = isFeatureEnabled("canvasSettings") && getCanvasTransport() !== null && view !== "global";
  return useMemo(() => {
    if (!on || !ids || !ids.includes(cardId) || !record || record.settings.length === 0) return undefined;
    const byId = new Map(artifacts.map((a) => [a.id, a]));
    const globals = deriveGlobals(ids.map((id) => ({ answerId: id, settings: byId.get(id)?.resolved_intent?.settings })));
    const v = canvasCardView(cardId, globals, record.settings, controls);
    return Object.keys(v.fromCanvas).length === 0 && v.notUsed.length === 0 ? undefined : v;
  }, [on, ids, record, artifacts, controls, cardId]);
}

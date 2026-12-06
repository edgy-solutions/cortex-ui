/**
 * What a card shows of its canvas's set settings (`canvasSettings` flag): the value it holds read-only
 * where the server says it landed, and the one set setting it does not follow. `undefined` off the canvas,
 * with the flag off, with no canvas transport, or when the served body gives the card nothing to show.
 */
import { useMemo } from "react";
import { canvasCardKey, canvasCardView, type CanvasCardView } from "@/lib/canvasSettings";
import { getCanvasTransport } from "@/lib/canvasTransport";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useStageStore } from "@/store/useStageStore";

export function useCanvasCardView(cardId: string): CanvasCardView | undefined {
  const view = useStageStore((s) => s.view);
  const state = useCanvasStore((s) => s.canvasState[view]);
  const drawn = useCanvasStore((s) => s.canvasDrawn);
  const controls = useCanvasStore((s) => s.controls);
  const on = isFeatureEnabled("canvasSettings") && getCanvasTransport() !== null && view !== "global";
  return useMemo(() => {
    if (!on || !state) return undefined;
    const entry = state.cards.find((c) => c.itemId === cardId || c.head === cardId || drawn[canvasCardKey(view, c.itemId)] === cardId);
    return entry ? canvasCardView(entry, state.settings, controls[cardId]) : undefined;
  }, [on, state, drawn, controls, cardId, view]);
}

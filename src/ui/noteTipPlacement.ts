/** A rectangle in screen pixels: the node's box as the user sees it, or the card's own size. */
export interface TipRect {
  x: number
  y: number
  w: number
  h: number
}

export interface TipSize {
  w: number
  h: number
}

/** Gap between the node and its card, and the smallest distance to the canvas edge. */
export const TIP_GAP = 8

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/**
 * Where the note card goes, in canvas pixels (the card lives outside `.world`, so it is never
 * scaled by the zoom). Centred under the node; when it does not fit below, above the node; and
 * always kept inside the canvas so the card is never clipped by the canvas edge. A card taller
 * than the canvas is pinned to the top instead of being pushed out of sight.
 */
export function noteTipPlacement(anchor: TipRect, canvas: TipSize, tip: TipSize): { left: number; top: number } {
  const left = clamp(anchor.x + anchor.w / 2 - tip.w / 2, TIP_GAP, Math.max(TIP_GAP, canvas.w - tip.w - TIP_GAP))

  const below = anchor.y + anchor.h + TIP_GAP
  const above = anchor.y - tip.h - TIP_GAP
  let top = below
  // No room under the node, but there is some over it: flip up.
  if (below + tip.h > canvas.h - TIP_GAP && above >= TIP_GAP) top = above
  top = clamp(top, TIP_GAP, Math.max(TIP_GAP, canvas.h - tip.h - TIP_GAP))

  return { left, top }
}

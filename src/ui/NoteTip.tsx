import { useLayoutEffect, useRef, useState } from 'react'
import type { MindNode } from '../core/types'
import { NotesView } from './NotesView'
import { noteTipPlacement, type TipRect, type TipSize } from './noteTipPlacement'

export interface NoteTipProps {
  node: MindNode
  /** The node's box in canvas pixels (its world box transformed by the current view). */
  anchor: TipRect
  /** The canvas size in CSS pixels; the card never leaves it. */
  canvas: TipSize
  onPointerEnter: () => void
  onPointerLeave: () => void
}

/**
 * The card shown while hovering a node that has notes. The canvas renders it outside `.world`, so
 * the map zoom never scales it: its position comes from screen-pixel props alone.
 */
export function NoteTip({ node, anchor, canvas, onPointerEnter, onPointerLeave }: NoteTipProps) {
  const ref = useRef<HTMLDivElement>(null)
  // Measured size; null until the first layout pass, so the card is never painted in a wrong place.
  const [size, setSize] = useState<TipSize | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () =>
      setSize((prev) => {
        const w = el.offsetWidth
        const h = el.offsetHeight
        // Same object when nothing moved on, so React skips a render that would change nothing.
        return prev && prev.w === w && prev.h === h ? prev : { w, h }
      })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    // Markdown appears a tick later and late fonts change the height: keep measuring.
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const place = noteTipPlacement(anchor, canvas, size ?? { w: 0, h: 0 })
  const notes = node.notes ?? ''

  return (
    <div
      ref={ref}
      className="note-tip"
      role="tooltip"
      data-testid="note-tip"
      data-note-tip-for={node.id}
      style={{ left: place.left, top: place.top, visibility: size ? 'visible' : 'hidden' }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      // Without this the canvas reads a press as the start of a pan and hides the card; the card
      // owns the pointer instead, so its text can be scrolled and selected.
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {node.notesFmt === 'md' ? (
        <NotesView md={notes} />
      ) : (
        <div dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
          {notes}
        </div>
      )}
    </div>
  )
}

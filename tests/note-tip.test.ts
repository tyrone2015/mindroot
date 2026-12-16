import { describe, expect, it } from 'vitest'
import { noteTipPlacement, TIP_GAP } from '../src/ui/noteTipPlacement'

const canvas = { w: 1000, h: 800 }
const tip = { w: 200, h: 100 }

describe('noteTipPlacement: where the notes card goes', () => {
  it('sits centred under the node', () => {
    const p = noteTipPlacement({ x: 300, y: 200, w: 80, h: 30 }, canvas, tip)
    expect(p.left).toBe(300 + 40 - 100) // centred on the node
    expect(p.top).toBe(200 + 30 + TIP_GAP) // one gap under it
  })

  it('flips above the node when there is no room below', () => {
    const p = noteTipPlacement({ x: 300, y: 740, w: 80, h: 30 }, canvas, tip)
    expect(p.top).toBe(740 - 100 - TIP_GAP)
    expect(p.top + tip.h).toBeLessThanOrEqual(canvas.h - TIP_GAP)
  })

  it('stays inside the canvas left and right', () => {
    expect(noteTipPlacement({ x: 0, y: 200, w: 20, h: 30 }, canvas, tip).left).toBe(TIP_GAP)
    const right = noteTipPlacement({ x: 980, y: 200, w: 60, h: 30 }, canvas, tip)
    expect(right.left).toBe(canvas.w - tip.w - TIP_GAP)
  })

  it('never leaves the canvas: a card taller than the canvas is pinned to the top', () => {
    const tall = { w: 200, h: 900 }
    expect(noteTipPlacement({ x: 300, y: 500, w: 80, h: 30 }, canvas, tall).top).toBe(TIP_GAP)
    // a node scrolled above the top edge still gets a card that starts inside the canvas
    expect(noteTipPlacement({ x: 300, y: -120, w: 80, h: 30 }, canvas, tip).top).toBe(TIP_GAP)
  })

  it('a card that fits above nor below is kept inside the canvas bottom', () => {
    const p = noteTipPlacement({ x: 300, y: 640, w: 80, h: 30 }, { w: 1000, h: 700 }, tip)
    expect(p.top).toBeGreaterThanOrEqual(TIP_GAP)
    expect(p.top + tip.h).toBeLessThanOrEqual(700 - TIP_GAP + 0.001)
  })
})

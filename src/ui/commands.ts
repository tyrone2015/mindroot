import { THEMES } from '../core/themes'
import { summariesWithoutSide } from '../core/layout'
import type { BgKind, EdgeKind, FontId, LayoutKind } from '../core/types'
import { t } from '../i18n'
import { isTauri, modKey } from '../io/env'
import {
  addChild, addFloatAt, addSibling, commit, cycleProgress, deleteSelection, duplicateSelection, expandToLevel, floatSelection, groupSelection, indent, outdent, redo, reorder, select,
  selectAll, setConnectFrom, summaryRefusal, summarizeSelection, toggleFocus, startEdit, toggleCollapse, undo, ungroupSelection, useDoc, primary,
  type SummaryRefusal,
} from '../state/doc'
import { flushSave } from '../state/persist'
import { saveCopyAs, saveNow } from '../state/saveTarget'
import { startPresentation } from '../state/present'
import { createMap, refreshLibrary, useLibrary } from '../state/library'
import { saveAsTemplate } from '../state/templates'
import { useRegistry } from '../plugins/host'
import { startTour } from '../state/tour'
import { cycleTheme, goTo, toast, ui } from '../state/ui'
import { fitView, screenToWorld, setView, useView, zoomBy } from '../state/view'

export interface Command {
  id: string
  title: string
  group: string
  hint?: string
  /** More words that find this command in the palette. */
  keywords?: string
  run: () => void
}

export const LAYOUTS: { id: LayoutKind; name: string }[] = [
  { id: 'mindmap', name: 'Mind map (both sides)' },
  { id: 'right', name: 'Right tree' },
  { id: 'left', name: 'Left tree' },
  { id: 'down', name: 'Org chart (down)' },
  { id: 'up', name: 'Org chart (up)' },
  { id: 'radial', name: 'Radial' },
]
export const EDGES: { id: EdgeKind; name: string }[] = [
  { id: 'curve', name: 'Curved' },
  { id: 'elbow', name: 'Elbow' },
  { id: 'straight', name: 'Straight' },
]
export const BGS: { id: BgKind; name: string }[] = [
  { id: 'dots', name: 'Dots' },
  { id: 'grid', name: 'Grid' },
  { id: 'none', name: 'Plain' },
]

export const setLayout = (layout: LayoutKind) => {
  commit((d) => void (d.layout = layout))
  // a bracket hangs on one side of the ideas it covers: say so when this layout gives it none
  const s = useDoc.getState()
  if (s.doc && s.layout && summariesWithoutSide(s.doc, s.layout).length) {
    toast(t('This layout has no one side for the summary bracket, so it wraps the middle of the map. Use the Right tree layout to see it properly.'))
  }
  setTimeout(fitCurrent, 30)
}
/**
 * Say why a bracket was not added. A bracket hangs on one side of the ideas it covers, so when
 * the layout leaves it no side the message names the layout that does (the same rule the layout
 * uses, see summaryProblem).
 */
export function summaryRefusedToast(refusal: SummaryRefusal) {
  if (refusal.reason === 'selection') return toast(t('Select two or more neighbouring siblings for a bracket'))
  toast(t(refusal.problem === 'radial'
    ? 'The radial layout has no side to hang a summary bracket on. Use the Right tree, Left tree or org chart layout.'
    : 'In the Mind map layout the ideas next to the centre stand on both sides, so no bracket can cover these. Select neighbours on the same side, or use the Right tree layout.'))
}
export const setEdge = (edge: EdgeKind) => commit((d) => void (d.edge = edge))
export const setMapTheme = (id: string) => commit((d) => { d.themeId = id; delete d.customTheme })
export const setFont = (font: FontId | undefined) => commit((d) => { if (font && font !== 'inter') d.font = font; else delete d.font })
export const setDirection = (dir: 'ltr' | 'rtl') => {
  commit((d) => { if (dir === 'rtl') d.dir = 'rtl'; else delete d.dir })
  setTimeout(fitCurrent, 30)
}
export const setBg = (bg: BgKind) => commit((d) => void (d.bg = bg))

export function fitCurrent(animate = true) {
  const l = useDoc.getState().layout
  if (l) fitView(l.bounds, animate)
}

export function fitSelection() {
  const { layout, selection } = useDoc.getState()
  if (!layout) return
  const boxes = selection.map((id) => layout.boxes[id]).filter(Boolean)
  if (!boxes.length) return fitCurrent()
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w))
  const y1 = Math.max(...boxes.map((b) => b.y + b.h))
  fitView({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
}

export function resetZoom() {
  const { w, h, k, x, y } = useView.getState()
  const cx = (w / 2 - x) / k
  const cy = (h / 2 - y) / k
  setView({ k: 1, x: w / 2 - cx, y: h / 2 - cy })
}

export async function goHome() {
  await flushSave()
  goTo({ name: 'dashboard' })
}

export async function newMapAndOpen() {
  await flushSave()
  const id = await createMap('blank')
  goTo({ name: 'editor', id })
}

/** World position of the middle of the visible canvas. */
function centre(): [number, number] {
  const { w, h } = useView.getState()
  const p = screenToWorld(w / 2, h / 2)
  return [p.x, p.y]
}

export function buildCommands(): Command[] {
  const c = (group: string, id: string, title: string, run: () => void, hint?: string): Command => ({ group: t(group), id, title: t(title), run, hint })
  const list: Command[] = [
    c('Edit', 'child', 'Add child', () => addChild(), 'Tab'),
    c('Edit', 'sibling', 'Add sibling', () => addSibling(), 'Enter'),
    c('Edit', 'sibling-before', 'Add sibling above', () => addSibling(true), 'Shift Enter'),
    c('Edit', 'edit', 'Edit text', () => startEdit(), 'F2'),
    c('Edit', 'dup', 'Duplicate', duplicateSelection, `${modKey} D`),
    c('Edit', 'del', 'Delete', deleteSelection, 'Del'),
    c('Edit', 'undo', 'Undo', undo, `${modKey} Z`),
    c('Edit', 'redo', 'Redo', redo, `${modKey} ⇧ Z`),
    c('Edit', 'selall', 'Select all', selectAll, `${modKey} A`),
    c('Edit', 'indent', 'Indent (make child of previous)', indent, '⌥ →'),
    c('Edit', 'outdent', 'Outdent (move up a level)', outdent, '⌥ ←'),
    c('Edit', 'up', 'Move up among siblings', () => reorder(-1), '⌥ ↑'),
    c('Task', 'progress', 'Cycle task progress (25 / 50 / 75 / 100 %)', () => {
      if (!useDoc.getState().doc || !useDoc.getState().selection.length) toast(t('Select a node first'))
      else cycleProgress()
    }),
    c('Edit', 'down', 'Move down among siblings', () => reorder(1), '⌥ ↓'),
    c('Edit', 'connect', 'Link to another node…', () => {
      const p = primary()
      if (p) {
        setConnectFrom(p)
        toast(t('Click the node to link to · Esc to cancel'))
      }
    }),
    c('Arrange', 'group', 'Group selected siblings (boundary)', () => {
      if (!groupSelection()) toast(t('Select nodes that share the same parent to group them'))
    }),
    c('Arrange', 'ungroup', 'Remove group around selection', () => {
      if (!ungroupSelection()) toast(t('The selection is not in a group'))
    }),
    c('Arrange', 'summary', 'Add summary bracket over selected siblings', () => {
      const refusal = summaryRefusal()
      if (refusal) summaryRefusedToast(refusal)
      else if (!summarizeSelection()) toast(t('Select two or more neighbouring siblings for a bracket'))
    }),
    c('Arrange', 'float', 'Make selection a floating branch', () => {
      if (!floatSelection()) toast(t('Select a node that is not the central idea'))
    }),
    c('Arrange', 'new-float', 'Add floating node', () => addFloatAt(...centre())),
    c('Arrange', 'new-sticky', 'Add sticky note', () => addFloatAt(...centre(), true)),
    c('View', 'present', 'Present: one idea at a time', () => { if (!startPresentation('node')) toast(t('Add some ideas to present first')) }, 'F5'),
    c('View', 'present-branch', 'Present: one branch at a time', () => { if (!startPresentation('branch')) toast(t('Add some ideas to present first')) }),
    c('View', 'focus', 'Focus on selected branch / leave focus', () => { toggleFocus(); setTimeout(fitCurrent, 30) }, `${modKey} .`),
    c('View', 'collapse', 'Collapse / expand', () => toggleCollapse(), 'Space'),
    c('View', 'expand-all', 'Expand all', () => expandToLevel(null)),
    c('View', 'collapse-1', 'Collapse to level 1', () => expandToLevel(1)),
    c('View', 'collapse-2', 'Collapse to level 2', () => expandToLevel(2)),
    c('View', 'fit', 'Fit map to screen', () => fitCurrent(), `${modKey} 0`),
    c('View', 'fit-sel', 'Zoom to selection', fitSelection),
    c('View', 'zoom100', 'Actual size', resetZoom, `${modKey} 1`),
    c('View', 'zin', 'Zoom in', () => zoomBy(1.25), `${modKey} =`),
    c('View', 'zout', 'Zoom out', () => zoomBy(0.8), `${modKey} -`),
    c('View', 'outline', 'Toggle outline panel', ui.toggleOutline, `${modKey} ⇧ O`),
    c('View', 'inspector', 'Toggle side panel', ui.toggleInspector, `${modKey} I`),
    c('View', 'theme-mode', 'Switch light / dark / system', cycleTheme),
    c('View', 'clear-tags', 'Clear tag filter', () => ui.setTagFilter([])),
    c('Map', 'dir-rtl', 'Direction: right to left (mirror the map)', () => setDirection('rtl')),
    c('Map', 'dir-ltr', 'Direction: left to right', () => setDirection('ltr')),
    c('Map', 'search', 'Find in map', () => ui.setSearch(true), `${modKey} F`),
    c('Map', 'save-now', 'Save now', () => void saveNow(), `${modKey} S`),
    {
      ...c('Map', 'save-copy', 'Save a copy…', () => void saveCopyAs(), `${modKey} ⇧ S`),
      keywords: t('save as choose location folder where backup copy file json'),
    },
    c('Map', 'export', 'Export…', () => ui.setExport(true), `${modKey} E`),
    c('Map', 'history', 'History of this map…', () => ui.setHistory(true)),
    c('Map', 'compare', 'Compare with another map…', () => { if (!useLibrary.getState().loaded) void refreshLibrary(); ui.setComparePicker(true) }),
    c('Map', 'save-template', 'Save this map as a template', () => {
      void saveAsTemplate().then(() => toast(t('Saved as a template. Find it on the maps page.'), 'success')).catch((e) => toast(String(e instanceof Error ? e.message : e), 'error'))
    }),
    c('Map', 'new', 'New map', () => void newMapAndOpen()),
    c('Map', 'home', 'All maps', () => void goHome()),
    { ...c('Help', 'help', 'Keyboard shortcuts', () => ui.setHelp(true), '?'), keywords: t('? shortcut keys hotkeys cheat sheet') },
    { ...c('Help', 'tour', 'Show the quick tour', () => startTour(true)), keywords: t('tutorial guide intro start') },
    c('Help', 'settings', 'Settings and plugins…', () => ui.setSettings(true, 'general'), `${modKey} ,`),
  ]
  if (!isTauri) list.push({ ...c('Help', 'download', 'Download the desktop app', () => ui.setDownload(true)), keywords: t('install installer mac windows linux dmg exe app') })
  for (const l of LAYOUTS) list.push(c('Layout', `layout-${l.id}`, t('Layout: {name}', { name: t(l.name) }), () => setLayout(l.id)))
  for (const e of EDGES) list.push(c('Lines', `edge-${e.id}`, t('Lines: {name}', { name: t(e.name) }), () => setEdge(e.id)))
  for (const th of THEMES) list.push(c('Theme', `theme-${th.id}`, t('Colour theme: {name}', { name: t(th.name) }), () => setMapTheme(th.id)))
  for (const b of BGS) list.push(c('Theme', `bg-${b.id}`, t('Background: {name}', { name: t(b.name) }), () => setBg(b.id)))
  for (const p of useRegistry.getState().commands) list.push({ id: p.id, title: p.title, group: p.group, hint: p.hint, run: p.run })
  return list
}

export { select }

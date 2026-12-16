import type { MapDoc } from '../../../core/types'
import { orderedIds } from '../../../core/tree'
import type { ChatMessage } from './client'

/** Only this much of a map is ever sent to a model: the selected branches, capped. */
export const MAX_IDEAS = 200

/** Only the notes of this many ideas are sent for a selection of several ideas. */
const MAX_NOTE_NODES = 20

/** Only this much of one note is sent to a model. */
const NOTE_CHARS = 240

const clip = (s: string, n = 300) => s.replace(/\s+/g, ' ').trim().slice(0, n)

/** Texts of the ancestors of `id`, from the central idea down (not including the node itself). */
function pathTo(doc: MapDoc, id: string): string[] {
  const out: string[] = []
  for (let p = doc.nodes[id]?.parentId; p; p = doc.nodes[p]?.parentId ?? null) out.unshift(clip(doc.nodes[p].text) || '(empty)')
  return out
}

/**
 * The selected ids that each need their own branch: unknown ids are dropped, repeats collapse,
 * an id that sits inside another selected branch is dropped too (it is already part of that
 * branch), and the rest comes back in document order.
 */
export function selectedRoots(doc: MapDoc, ids: string[]): string[] {
  const unique = [...new Set(ids)].filter((id) => doc.nodes[id])
  const set = new Set(unique)
  const keep = unique.filter((id) => {
    for (let n = doc.nodes[id]; n?.parentId; n = doc.nodes[n.parentId]) if (set.has(n.parentId)) return false
    return true
  })
  const rank = new Map(orderedIds(doc).map((id, i) => [id, i] as const))
  // an id the walk from the central idea never reaches keeps its own place at the end
  return keep.sort((a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER))
}

/** The branch of `id` as an indented list, at most `limit` ideas. */
export function branchOutline(doc: MapDoc, id: string, limit = MAX_IDEAS): string {
  const lines: string[] = []
  let total = 0
  let shown = 0
  const walk = (nid: string, depth: number) => {
    total++
    if (shown < limit) {
      lines.push(`${'  '.repeat(depth)}- ${clip(doc.nodes[nid].text) || '(empty)'}`)
      shown++
    }
    for (const c of doc.nodes[nid].children) walk(c, depth + 1)
  }
  walk(id, 0)
  if (total > shown) lines.push(`(… ${total - shown} more ideas not shown)`)
  return lines.join('\n')
}

/** How much of a whole selection has been written out so far. */
interface Budget {
  /** ideas written out */
  shown: number
  /** ideas seen */
  total: number
  /** ideas whose notes were added */
  notes: number
}

/**
 * Like `branchOutline`, but the idea limit is shared with the other selected branches and the
 * notes of the ideas that have them are added, so a summary can cover what the notes say.
 */
function branchWithNotes(doc: MapDoc, id: string, budget: Budget, limit = MAX_IDEAS): string[] {
  const lines: string[] = []
  const walk = (nid: string, depth: number) => {
    const n = doc.nodes[nid]
    budget.total++
    if (budget.shown < limit) {
      const pad = '  '.repeat(depth)
      lines.push(`${pad}- ${clip(n.text) || '(empty)'}`)
      budget.shown++
      const notes = clip(n.notes ?? '', NOTE_CHARS)
      if (notes && budget.notes < MAX_NOTE_NODES) {
        budget.notes++
        lines.push(`${pad}    notes: ${notes}`)
      }
    }
    for (const c of n.children) walk(c, depth + 1)
  }
  walk(id, 0)
  return lines
}

const BASE = 'You help people build mind maps. Reply with JSON only, with no other text. Write in the same language as the map.'

function context(doc: MapDoc, id: string): string {
  const path = pathTo(doc, id)
  return `${path.length ? `Path from the central idea: ${path.join(' > ')}\n\n` : ''}The selected idea and what is under it:\n${branchOutline(doc, id)}`
}

/** The user message for the summarize command: one block per selected branch, sharing the limit. */
function selectionContext(doc: MapDoc, roots: string[], one = false): string {
  const budget: Budget = { shown: 0, total: 0, notes: 0 }
  const blocks = roots.map((id) => {
    const path = pathTo(doc, id)
    const title = clip(doc.nodes[id].text, 120) || '(empty)'
    return [`### ${title}`, ...(path.length ? [`Path from the central idea: ${path.join(' > ')}`] : []), ...branchWithNotes(doc, id, budget)].join('\n')
  })
  const cut = budget.total - budget.shown
  const head = one
    ? 'The selected idea and what is under it (the notes are included where the idea has them):'
    : 'The selected ideas and what is under them, one branch after another (notes are given where the ideas have them):'
  return head + '\n\n' + blocks.join('\n\n') + (cut > 0 ? `\n(… ${cut} more ideas not shown)` : '')
}

export function expandMessages(doc: MapDoc, id: string): ChatMessage[] {
  return [
    { role: 'system', content: `${BASE} Suggest 3 to 7 new ideas that belong directly under the selected idea. Each is short (at most 8 words) and different from the ones already there. Reply as {"items": ["…", "…"]}.` },
    { role: 'user', content: context(doc, id) },
  ]
}

export function gapsMessages(doc: MapDoc, id: string): ChatMessage[] {
  return [
    { role: 'system', content: `${BASE} Find what is missing: 3 to 6 important topics that belong under the selected idea but are not covered yet. Each is short (at most 8 words). Reply as {"items": ["…", "…"]}.` },
    { role: 'user', content: context(doc, id) },
  ]
}

/**
 * Summarize the selected ideas: one answer covers every selected branch (and its notes), whether
 * one idea or several are selected.
 */
export function summarizeSelectionMessages(doc: MapDoc, ids: string[]): ChatMessage[] {
  const roots = selectedRoots(doc, ids)
  const id = roots[0] ?? ids[0]
  if (roots.length < 2) {
    return [
      {
        role: 'system',
        content: `${BASE} Summarize the selected idea and everything under it in 2 to 5 sentences. Plain Markdown is allowed. The notes in the outline are part of what you summarize. Reply as {"text": "…"}.`,
      },
      { role: 'user', content: selectionContext(doc, [id], true) },
    ]
  }
  return [
    {
      role: 'system',
      content: `${BASE} Summarize the selected ideas and everything under them in 2 to 5 sentences. Plain Markdown is allowed. The notes in the outline are part of what you summarize. Reply as {"text": "…"}.`,
    },
    { role: 'user', content: selectionContext(doc, roots) },
  ]
}

export function summarizeMessages(doc: MapDoc, id: string): ChatMessage[] {
  return summarizeSelectionMessages(doc, [id])
}

/** A summary bracket label sits on one line beside the bracket, so it has to stay short. */
export const SUMMARY_LABEL_CHARS = 24

/**
 * The label a model gives for a summary bracket, made safe to draw beside a bracket: one line,
 * no Markdown marks, no wrapping quotes, no full stop, and never longer than the bracket label
 * can show. Comes back empty when nothing usable is left, so the caller can say so.
 */
export function summaryLabel(text: string): string {
  let flat = text.replace(/[\r\n\t]+/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
  // peel quotes and end marks until nothing more comes off, so “Alpha”. still reads Alpha
  for (let i = 0; i < 4; i++) {
    const next = flat
      .replace(/^["'“”‘’«»「」『』]+/, '')
      .replace(/["'“”‘’«»「」『』]+$/, '')
      .replace(/[.。!！,，;；:：]+$/, '')
      .trim()
    if (next === flat) break
    flat = next
  }
  if (flat.length <= SUMMARY_LABEL_CHARS) return flat
  const cut = flat.slice(0, SUMMARY_LABEL_CHARS)
  // prefer ending on a word gap when there is one near the cut (Latin text); CJK has none and is cut as is
  const gap = cut.lastIndexOf(' ')
  return (gap >= SUMMARY_LABEL_CHARS * 0.6 ? cut.slice(0, gap) : cut).trim()
}

/**
 * The user message for the summary-node command: the same selected branches and notes that the
 * notes summary sends, with an answer that has to fit in a bracket label.
 */
export function summaryNodeMessages(doc: MapDoc, ids: string[]): ChatMessage[] {
  const roots = selectedRoots(doc, ids)
  const id = roots[0] ?? ids[0]
  if (roots.length < 2) {
    return [
      {
        role: 'system',
        content: `${BASE} Write one short label of at most ${SUMMARY_LABEL_CHARS} characters that sums up the selected idea and everything under it. Plain text on one line, no Markdown, no quotes, no full stop. The notes in the outline are part of what you sum up. Reply as {"text": "…"}.`,
      },
      { role: 'user', content: selectionContext(doc, [id], true) },
    ]
  }
  return [
    {
      role: 'system',
      content: `${BASE} Write one short label of at most ${SUMMARY_LABEL_CHARS} characters that sums up the selected ideas and everything under them. Plain text on one line, no Markdown, no quotes, no full stop. The notes in the outline are part of what you sum up. Reply as {"text": "…"}.`,
    },
    { role: 'user', content: selectionContext(doc, roots) },
  ]
}

export function rewriteMessages(doc: MapDoc, id: string): ChatMessage[] {
  return [
    { role: 'system', content: `${BASE} Rewrite the text of the selected idea so it is clearer and shorter. Keep its meaning. Reply as {"text": "…"}.` },
    { role: 'user', content: `${context(doc, id)}\n\nText to rewrite: ${clip(doc.nodes[id].text, 500) || '(empty)'}` },
  ]
}

/** Only this much of a pasted text is sent to a model. */
export const MAX_SOURCE_CHARS = 12_000

/** A whole new map from a topic or from a pasted text. */
export function generateMessages(source: string): ChatMessage[] {
  const text = source.trim().slice(0, MAX_SOURCE_CHARS)
  return [
    {
      role: 'system',
      content:
        'You make mind maps. Reply with JSON only, with no other text. Write in the same language as the input. ' +
        'If the input is a short topic or a question, make a map of that topic from what you know. ' +
        'If the input is a longer text (notes, an article, a transcript), make a map of what the text says and add nothing that is not in it. ' +
        'The map has a short title, 4 to 7 main branches, and 2 to 5 ideas under each branch. Add a third level only where it helps. ' +
        'At most 60 ideas in total. Each idea is short (at most 8 words) and is not a full sentence. ' +
        'Reply as {"title": "…", "children": [{"text": "…", "children": [{"text": "…"}]}]}.',
    },
    { role: 'user', content: text },
  ]
}

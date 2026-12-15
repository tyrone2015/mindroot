import { strToU8, zipSync } from 'fflate'
import { effectiveProgress } from '../tasks'
import type { MapDoc, MindNode } from '../types'
import { floatIds } from '../tree'
import { xmindMarkerForProgress } from '../xmind'

interface XTopic {
  id: string
  class: 'topic'
  title: string
  notes?: { plain: { content: string } }
  href?: string
  labels?: string[]
  markers?: { markerId: string }[]
  children?: { attached: XTopic[] }
}

function topicOf(doc: MapDoc, id: string): XTopic {
  const n: MindNode = doc.nodes[id]
  const t: XTopic = { id: `mr-${n.id}`, class: 'topic', title: n.text }
  if (n.notes?.trim()) t.notes = { plain: { content: n.notes } }
  if (n.link) t.href = n.link
  if (n.tags?.length) t.labels = [...n.tags]
  const progress = effectiveProgress(n)
  if (progress !== undefined) t.markers = [{ markerId: xmindMarkerForProgress(progress) }]
  // Floating nodes have no parent to hang from; XMind's root is the only safe place for them.
  const kids = id === doc.root ? [...n.children, ...floatIds(doc)] : n.children
  if (kids.length) t.children = { attached: kids.map((c) => topicOf(doc, c)) }
  return t
}

/**
 * Write an `.xmind` file (XMind 2020+ JSON format). Task progress becomes XMind's own
 * task-progress markers, so the quarter rings look the same in XMind and re-import here.
 */
export function toXmind(doc: MapDoc): Uint8Array {
  const root = topicOf(doc, doc.root)
  const sheetId = `mindroot-${doc.meta.createdAt.toString(36)}`
  const content = [
    {
      id: sheetId,
      class: 'sheet',
      title: doc.meta.title || 'Sheet 1',
      topicPositioning: 'fixed',
      rootTopic: root,
    },
  ]
  const metadata = {
    creator: { name: 'Mindroot', version: '0.3.0' },
    activeSheetId: sheetId,
    dataStructureVersion: '2',
  }
  const manifest = {
    'file-entries': {
      'content.json': {},
      'metadata.json': {},
      'resources/': {},
    },
  }
  return zipSync({
    'content.json': strToU8(JSON.stringify(content)),
    'metadata.json': strToU8(JSON.stringify(metadata)),
    'manifest.json': strToU8(JSON.stringify(manifest)),
  })
}

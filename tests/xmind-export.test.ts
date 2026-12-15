import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { toXmind } from '../src/core/export/xmind'
import { fromXmind } from '../src/core/import/xmind'
import { docFromOutline, type OutNode } from '../src/core/outline'
import type { MapDoc, NodeProgress } from '../src/core/types'

const byText = (d: MapDoc, text: string) => Object.values(d.nodes).find((n) => n.text === text)!

function sample(): MapDoc {
  const outline: OutNode[] = [
    {
      text: 'Launch',
      children: [
        { text: 'Specs', progress: 25, notes: 'First note', link: 'https://example.com/specs', tags: ['docs'], children: [] },
        {
          text: 'Build',
          progress: 50,
          children: [{ text: 'Tests', progress: 75, children: [] }],
        },
        { text: 'Ship', progress: 100, children: [] },
        { text: 'Plain', children: [] },
      ],
    },
  ]
  return docFromOutline(outline, 'x')
}

describe('XMind export', () => {
  it('writes a zip with content.json, metadata.json and manifest.json', () => {
    const files = unzipSync(toXmind(sample()))
    expect(Object.keys(files).sort()).toEqual(['content.json', 'manifest.json', 'metadata.json'])
    const content = JSON.parse(strFromU8(files['content.json'])) as { id: string; class: string; rootTopic: { title: string; children: { attached: { title: string; markers?: { markerId: string }[] }[] } } }[]
    expect(content).toHaveLength(1)
    expect(content[0].class).toBe('sheet')
    expect(content[0].rootTopic.title).toBe('Launch')
    const metadata = JSON.parse(strFromU8(files['metadata.json'])) as { activeSheetId: string }
    expect(metadata.activeSheetId).toBe(content[0].id)
  })

  it('turns progress into XMind task markers and keeps notes, links and labels', () => {
    const files = unzipSync(toXmind(sample()))
    const content = JSON.parse(strFromU8(files['content.json'])) as { rootTopic: { children: { attached: Record<string, unknown>[] } } }[]
    const children = content[0].rootTopic.children.attached
    const markerOf = (title: string) =>
      (children.find((c) => c.title === title)?.markers as { markerId: string }[] | undefined)?.map((m) => m.markerId)
    expect(markerOf('Specs')).toEqual(['task-quarter'])
    expect(markerOf('Build')).toEqual(['task-half'])
    expect(markerOf('Ship')).toEqual(['task-done'])
    expect(markerOf('Plain')).toBeUndefined()
    const specs = children.find((c) => c.title === 'Specs')!
    expect(specs.notes).toEqual({ plain: { content: 'First note' } })
    expect(specs.href).toBe('https://example.com/specs')
    expect(specs.labels).toEqual(['docs'])
    const build = children.find((c) => c.title === 'Build') as { children: { attached: { title: string; markers: { markerId: string }[] }[] } }
    expect(build.children.attached.find((c) => c.title === 'Tests')!.markers).toEqual([{ markerId: 'task-3quar' }])
  })

  it('round-trips progress, notes, links and tags through fromXmind', async () => {
    const back = await fromXmind(toXmind(sample()))
    const expected: Record<string, NodeProgress | undefined> = { Specs: 25, Build: 50, Tests: 75, Ship: 100, Plain: undefined }
    for (const [text, progress] of Object.entries(expected)) {
      expect(byText(back, text).progress).toBe(progress)
    }
    expect(byText(back, 'Specs').notes).toBe('First note')
    expect(byText(back, 'Specs').link).toBe('https://example.com/specs')
    expect(byText(back, 'Specs').tags).toEqual(['docs'])
  })
})

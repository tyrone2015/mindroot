// @vitest-environment jsdom
import { describe, expect, it, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { produce } from 'immer'
import { effectiveProgress, nextProgress, nodeProgressMap, setProgress, setTaskDone, taskStatusOf } from '../src/core/tasks'
import { docFromOutline, parseOutline, sanitizeDoc } from '../src/core/outline'
import { parseDocText, serializeDoc } from '../src/core/format'
import { PROGRESS_STEPS, type NodeProgress } from '../src/core/types'
import { getLocale, setLocale, t } from '../src/i18n'
import { zh } from '../src/i18n/zh'
import { ui, useUi } from '../src/state/ui'

const sample = () => docFromOutline(parseOutline('# Root\n- A\n  - A1\n- B'))

afterEach(() => setLocale('en'))

describe('task progress steps', () => {
  it('cycles 25 → 50 → 75 → 100 → none', () => {
    expect(nextProgress(undefined)).toBe(25)
    expect(nextProgress(25)).toBe(50)
    expect(nextProgress(50)).toBe(75)
    expect(nextProgress(75)).toBe(100)
    expect(nextProgress(100)).toBeUndefined()
  })

  it('has exactly the four steps 25, 50, 75 and 100', () => {
    expect([...PROGRESS_STEPS]).toEqual([25, 50, 75, 100])
  })
})

describe('progress in the document model', () => {
  it('keeps valid progress values when sanitizing', () => {
    const d = produce(sample(), (x) => {
      const ids = Object.keys(x.nodes)
      x.nodes[ids[1]].progress = 25
      x.nodes[ids[2]].progress = 75
      x.nodes[ids[3]].progress = 100
    })
    const clean = sanitizeDoc(d)
    const vals = Object.values(clean.nodes)
      .map((n) => n.progress)
      .filter((p): p is NodeProgress => p !== undefined)
    expect(vals.sort((a, b) => a - b)).toEqual([25, 75, 100])
  })

  it('drops progress values that are not one of the four steps', () => {
    for (const bad of [0, 30, 80, -25, 33.3, '50', null]) {
      const d = produce(sample(), (x) => {
        const id = Object.keys(x.nodes)[1]
        ;(x.nodes[id] as any).progress = bad
      })
      const clean = sanitizeDoc(d)
      expect(clean.nodes[Object.keys(clean.nodes)[1]].progress).toBeUndefined()
    }
  })

  it('round-trips progress through JSON Lines', () => {
    const d = produce(sample(), (x) => {
      x.nodes[Object.keys(x.nodes)[1]].progress = 100
    })
    const back = parseDocText(serializeDoc(d, () => undefined)) as { nodes: Record<string, { progress?: NodeProgress }> }
    const values = Object.values(back.nodes)
      .map((n) => n.progress)
      .filter((p) => p !== undefined)
    expect(values).toEqual([100])
  })
})

describe('i18n', () => {
  it('returns the English key by default and Chinese after switching', () => {
    setLocale('en')
    expect(t('Settings')).toBe('Settings')
    setLocale('zh')
    expect(getLocale()).toBe('zh')
    expect(t('Settings')).toBe('设置')
    expect(t('General')).toBe('通用')
  })

  it('fills {name} placeholders and falls back to English for unknown keys', () => {
    setLocale('zh')
    expect(t('You have Mindroot {version}.', { version: '0.3.0' })).toBe('当前 Mindroot 版本：0.3.0。')
    expect(t('Press {shortcut} anywhere to capture a thought.', { shortcut: 'Alt+Space' })).toContain('Alt+Space')
    expect(t('Not translated yet: {n}', { n: 3 })).toBe('Not translated yet: 3')
  })

  it('remembers the choice in localStorage', () => {
    setLocale('zh')
    expect(localStorage.getItem('mindroot.locale')).toBe('zh')
    setLocale('en')
    expect(localStorage.getItem('mindroot.locale')).toBe('en')
  })

  it('has a non-empty translation for each dictionary entry, with matching placeholders', () => {
    const keys = Object.keys(zh)
    expect(keys.length).toBeGreaterThan(50)
    for (const key of keys) {
      const value = zh[key]
      expect(typeof value, key).toBe('string')
      expect(value.trim().length, key).toBeGreaterThan(0)
      const want = (key.match(/\{\w+\}/g) ?? []).sort()
      const got = (value.match(/\{\w+\}/g) ?? []).sort()
      expect(got, `placeholders of: ${key}`).toEqual(want)
    }
  })
})

describe('progress control is discoverable on every node', () => {
  const source = readFileSync('src/ui/NodeView.tsx', 'utf8')
  it('renders the ring button even when no progress is set yet', () => {
    expect(source).toContain("progress === undefined ? 'progress-badge is-empty' : 'progress-badge'")
    expect(source).not.toContain('{node.progress !== undefined && (\n        <button')
    expect(source).toContain('status-chip task-status')
  })
  it('has a Chinese label for the empty state', () => {
    expect(zh['Set task progress']).toBe('设置任务进度')
    expect(zh['Not started']).toBe('未开始')
    expect(zh['In progress']).toBe('进行中')
    expect(zh['Task status']).toBe('任务状态')
  })
})

describe('task status label follows the percentage', () => {
  it('maps no progress to not started, 25/50/75 to in progress and 100 to done', () => {
    expect(taskStatusOf({})).toBe('not-started')
    expect(taskStatusOf({ done: false })).toBe('not-started')
    expect(taskStatusOf({ progress: 25 })).toBe('in-progress')
    expect(taskStatusOf({ progress: 50 })).toBe('in-progress')
    expect(taskStatusOf({ progress: 75 })).toBe('in-progress')
    expect(taskStatusOf({ progress: 100 })).toBe('done')
    expect(taskStatusOf({ done: true })).toBe('done')
  })

  it('treats a legacy done flag as 100 percent', () => {
    expect(effectiveProgress({ done: true })).toBe(100)
    expect(effectiveProgress({ done: false })).toBeUndefined()
    expect(effectiveProgress({ progress: 50, done: false })).toBe(50)
  })

  it('keeps done and progress in step when either one changes', () => {
    const n = { id: 'a', parentId: null, children: [], text: 'A' } as unknown as Parameters<typeof setProgress>[0]
    setProgress(n, 50)
    expect([n.progress, n.done]).toEqual([50, false])
    setProgress(n, 100)
    expect([n.progress, n.done]).toEqual([100, true])
    setTaskDone(n, false)
    expect([n.progress, n.done]).toEqual([undefined, false])
    setTaskDone(n, true)
    expect([n.progress, n.done]).toEqual([100, true])
  })
})

describe('parent progress is calculated from its children', () => {
  const tree = () => docFromOutline(parseOutline('# Root\n- Parent\n  - A\n  - B\n- Leaf'))
  const byText = (d: ReturnType<typeof tree>, text: string) => Object.values(d.nodes).find((n) => n.text === text)!

  it('averages the children that have a percentage and ignores the ones without', () => {
    const d = tree()
    byText(d, 'A').progress = 50
    byText(d, 'B').progress = 100
    const map = nodeProgressMap(d)
    expect(map.get(byText(d, 'Parent').id)).toBe(75)
    expect(map.get(byText(d, 'Root').id)).toBe(75) // Leaf has no percentage, so it does not drag the average down
    expect(map.get(byText(d, 'Leaf').id)).toBeUndefined()
  })

  it('rounds the average to a whole percentage', () => {
    const d = tree()
    byText(d, 'A').progress = 25
    byText(d, 'B').progress = 50
    expect(nodeProgressMap(d).get(byText(d, 'Parent').id)).toBe(38)
  })

  it('leaves a parent unmarked when no child has any percentage (even if the parent has an old value)', () => {
    const d = tree()
    byText(d, 'Parent').progress = 50
    const map = nodeProgressMap(d)
    expect(map.get(byText(d, 'Parent').id)).toBeUndefined()
    expect(map.get(byText(d, 'Root').id)).toBeUndefined()
  })

  it('uses a child parent’s calculated percentage in the next level up', () => {
    const d = docFromOutline(parseOutline('# Root\n- Parent\n  - Child\n    - A\n    - B'))
    const parent = byText(d, 'Parent')
    parent.progress = 75 // a parent's old manual value is ignored
    byText(d, 'A').progress = 100
    byText(d, 'B').progress = 50
    const map = nodeProgressMap(d)
    expect(map.get(byText(d, 'Child').id)).toBe(75)
    expect(map.get(parent.id)).toBe(75)
    expect(map.get(byText(d, 'Root').id)).toBe(75)
  })
})

describe('settings dialog can scroll', () => {
  const dialog = readFileSync('src/ui/SettingsDialog.tsx', 'utf8')
  const css = readFileSync('src/styles/index.css', 'utf8')
  it('uses a flex body with an independently scrolling pane', () => {
    expect(dialog).toContain('className="settings-body"')
    expect(dialog).toContain('settings-pane')
    expect(css).toMatch(/\.settings-body\s*\{[^}]*display:\s*flex/)
    expect(css).toMatch(/\.settings-pane\s*\{[^}]*overflow-y:\s*auto/)
  })
  it('does not depend on grid-row utilities that may be missing from a build', () => {
    expect(dialog).not.toContain('grid-rows-[auto_minmax')
  })
  it('offers the task status label toggle, off by default', () => {
    expect(dialog).toContain('data-setting="show-task-status"')
    useUi.setState({ showTaskStatus: false })
    ui.setShowTaskStatus(true)
    expect(useUi.getState().showTaskStatus).toBe(true)
    expect(localStorage.getItem('mr.taskStatus')).toBe('1')
    ui.setShowTaskStatus(false)
    expect(useUi.getState().showTaskStatus).toBe(false)
    expect(localStorage.getItem('mr.taskStatus')).toBe('0')
  })
})

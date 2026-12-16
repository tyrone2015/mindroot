import { beforeEach, describe, expect, it, vi } from 'vitest'
import { docFromOutline, parseOutline } from '../src/core/outline'

// The native dialog and the disk are the only things mocked: the logic under test is the
// "which file does ⌘S write to, and when do we ask again" state machine (src/state/saveTarget.ts).
const io = vi.hoisted(() => ({
  pick: vi.fn(),
  write: vi.fn(),
  flush: vi.fn(async () => {}),
}))

vi.mock('../src/io/files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/files')>()
  return { ...real, pickSaveTarget: io.pick, writeToTarget: io.write }
})
vi.mock('../src/state/persist', () => ({ flushSave: io.flush, scheduleSave: () => {}, pauseSaves: () => () => {}, saveListeners: new Set() }))

/** Fresh module state per test: `chosen` lives in the module, like a session-long choice. */
async function load() {
  const save = await import('../src/state/saveTarget')
  const doc = await import('../src/state/doc')
  const ui = await import('../src/state/ui')
  doc.openDoc(docFromOutline(parseOutline('# Plan\n- A\n- B')))
  return { save, doc, ui }
}

const toasts = (ui: { useUi: { getState(): { toasts: { text: string; kind: string }[] } } }) => ui.useUi.getState().toasts.map((t) => t.text)

beforeEach(() => {
  vi.resetModules()
  io.pick.mockReset()
  io.write.mockReset()
  io.flush.mockClear()
})

describe('saving to a location the user chooses', () => {
  it('names the file after the map and asks for a Mindroot file', async () => {
    const { save } = await load()
    const doc = (await import('../src/state/doc')).useDoc.getState().doc!
    const opts = save.saveTargetOptions(doc)
    expect(opts.defaultName).toBe('Plan.mindroot.json')
    expect(opts.extensions).toEqual(['json'])
    expect(opts.label).toBe('Mindroot map')
    // characters a file name cannot hold are removed, and an empty title still gives a name
    expect(save.saveTargetOptions({ ...doc, meta: { ...doc.meta, title: 'a/b:c' } }).defaultName).toBe('a b c.mindroot.json')
    expect(save.saveTargetOptions({ ...doc, meta: { ...doc.meta, title: '' } }).defaultName).toBe('Mindroot map.mindroot.json')
  })

  it('writes a full-fidelity copy with fresh metadata, which can be read back', async () => {
    const { save, doc } = await load()
    const open = doc.useDoc.getState().doc!
    const text = save.saveCopyText(open)
    const back = JSON.parse(text)
    expect(back.meta.id).toBe(open.meta.id)
    expect(back.meta.title).toBe('Plan') // syncMeta ran on the copy
    expect(Object.values(back.nodes).map((n: any) => n.text).sort()).toEqual(['A', 'B', 'Plan'])
    // the open map itself is untouched
    expect(open.meta.thumb).toBeUndefined()
  })

  it('⌘S asks for a location the first time and then writes there without asking again', async () => {
    const { save, ui } = await load()
    io.pick.mockResolvedValueOnce({ name: 'notes.json', token: 't1' })
    io.write.mockResolvedValue({ name: 'notes.json', token: 't2' })

    expect(await save.saveToChosen()).toBe(true)
    expect(io.pick).toHaveBeenCalledTimes(1)
    expect(io.pick.mock.calls[0][0]).toMatchObject({ defaultName: 'Plan.mindroot.json', extensions: ['json'] })
    expect(io.write).toHaveBeenCalledTimes(1)
    expect(io.write.mock.calls[0][0]).toEqual({ name: 'notes.json', token: 't1' })
    expect(toasts(ui)).toContain('Saved a copy as notes.json')

    expect(await save.saveToChosen()).toBe(true)
    expect(io.pick).toHaveBeenCalledTimes(1) // no second dialog
    expect(io.write).toHaveBeenCalledTimes(2)
    expect(io.write.mock.calls[1][0]).toEqual({ name: 'notes.json', token: 't2' }) // the renewed grant
    expect(toasts(ui)).toContain('Saved to notes.json')
  })

  it('a cancelled dialog writes nothing and keeps the location chosen earlier', async () => {
    const { save, ui } = await load()
    io.pick.mockResolvedValueOnce({ name: 'notes.json', token: 't1' })
    io.write.mockResolvedValue({ name: 'notes.json', token: 't2' })
    await save.saveToChosen()

    io.pick.mockResolvedValueOnce(null) // the user pressed Cancel
    expect(await save.saveCopyAs()).toBe(false)
    expect(io.write).toHaveBeenCalledTimes(1)
    expect(io.flush).toHaveBeenCalled() // the vault copy is still written

    await save.saveToChosen()
    expect(io.pick).toHaveBeenCalledTimes(2) // only the two dialogs above
    expect(io.write).toHaveBeenCalledTimes(2)
    expect(toasts(ui).some((t) => t.startsWith('Could not save'))).toBe(false)
  })

  it('asks again after a write failed, and says why', async () => {
    const { save, ui } = await load()
    io.pick.mockResolvedValueOnce({ name: 'locked.json', token: 't1' })
    io.write.mockRejectedValueOnce(new Error('permission denied'))
    expect(await save.saveToChosen()).toBe(false)
    expect(toasts(ui)).toContain('Could not save: permission denied')

    io.pick.mockResolvedValueOnce({ name: 'other.json', token: 't3' })
    io.write.mockResolvedValue({ name: 'other.json', token: 't4' })
    expect(await save.saveToChosen()).toBe(true)
    expect(io.pick).toHaveBeenCalledTimes(2)
    expect(io.write.mock.calls[1][0]).toEqual({ name: 'other.json', token: 't3' })
  })

  it('another map asks for its own location', async () => {
    const { save, doc } = await load()
    io.pick.mockResolvedValue({ name: 'one.json', token: 't1' })
    io.write.mockResolvedValue({ name: 'one.json', token: 't2' })
    await save.saveToChosen()
    expect(io.pick).toHaveBeenCalledTimes(1)

    const other = docFromOutline(parseOutline('# Second\n- X'))
    doc.openDoc(other)
    await save.saveToChosen()
    expect(io.pick).toHaveBeenCalledTimes(2)
  })

  it('in the browser build ⌘S keeps its quick save and the copy is downloaded on demand', async () => {
    const { save, ui } = await load()
    await save.saveNow()
    expect(io.flush).toHaveBeenCalledTimes(1)
    expect(io.pick).not.toHaveBeenCalled()
    expect(toasts(ui)).toContain('Saved')

    // ⌘⇧S asks (in the browser: downloads the file) without touching the vault save first
    io.pick.mockResolvedValueOnce({ name: 'Plan.mindroot.json', token: null })
    io.write.mockResolvedValueOnce({ name: 'Plan.mindroot.json', token: null })
    await save.saveCopyAs()
    expect(io.write.mock.calls[0][1]).toContain('"text": "Plan"')
  })
})

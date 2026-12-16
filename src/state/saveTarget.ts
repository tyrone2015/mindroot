import { exportJson } from '../core/outline'
import type { MapDoc } from '../core/types'
import { t } from '../i18n'
import { isTauri } from '../io/env'
import { pickSaveTarget, safeFileName, writeToTarget, type SaveOptions, type SaveTarget } from '../io/files'
import { prepareForSave } from '../io/storage'
import { useDoc } from './doc'
import { flushSave } from './persist'
import { toast } from './ui'

/**
 * Saving where the user says.
 *
 * The open map always lives in the vault and autosaves there (that is what sync, thumbnails and
 * collaboration read), so nothing here replaces that. What these do is write a full-fidelity copy
 * of the map — the same JSON the "Mindroot file" export writes, re-importable — to a file the user
 * picks in the native save dialog, and remember that choice for the session so the next ⌘S writes
 * there again without asking. The chosen path never enters the web view: the desktop backend keeps
 * it and hands out single-use write grants (`src/io/files.ts`).
 */
interface Chosen {
  /** The map the user picked this file for: another map asks for its own location. */
  mapId: string
  target: SaveTarget
}

/** The file chosen for a map in this session, if any. Another map asks for its own location. */
let chosen: Chosen | null = null

/** Dialog options for a map: a full-fidelity Mindroot file named after the map. */
export function saveTargetOptions(doc: MapDoc): SaveOptions {
  return {
    defaultName: `${safeFileName(doc.meta.title || t('Mindroot map'))}.mindroot.json`,
    extensions: ['json'],
    label: t('Mindroot map'),
  }
}

/**
 * The text written to the chosen file. A copy of the document with its derived metadata (title,
 * counts, thumbnail, search text) refreshed, so the file is complete when opened somewhere else.
 */
export function saveCopyText(doc: MapDoc): string {
  const copy = structuredClone(doc)
  prepareForSave(copy)
  return exportJson(copy)
}

const failure = (e: unknown) => t('Could not save: {error}', { error: e instanceof Error ? e.message : String(e) })

/**
 * Ask where to save the open map, then write the copy there (⌘⇧S, or the first ⌘S of a map).
 * Cancelling the dialog writes nothing and keeps any location chosen earlier.
 */
export async function saveCopyAs(): Promise<boolean> {
  const doc = useDoc.getState().doc
  if (!doc) return false
  await flushSave() // the vault copy is always written first: a cancelled dialog loses nothing
  try {
    const picked = await pickSaveTarget(saveTargetOptions(doc))
    if (!picked) return false
    const kept = await writeToTarget(picked, saveCopyText(doc))
    chosen = { mapId: doc.meta.id, target: kept }
    toast(t('Saved a copy as {name}', { name: kept.name }), 'success')
    return true
  } catch (e) {
    toast(failure(e), 'error')
    return false
  }
}

/**
 * ⌘S: write the map to the file chosen earlier in this session, or ask for a location the first
 * time. The vault copy is flushed either way, so the map in the app is never out of date.
 */
export async function saveToChosen(): Promise<boolean> {
  const doc = useDoc.getState().doc
  if (!doc) return false
  const mine = chosen && chosen.mapId === doc.meta.id ? chosen.target : null
  if (!mine) return saveCopyAs()
  await flushSave()
  try {
    const kept = await writeToTarget(mine, saveCopyText(doc))
    chosen = { mapId: doc.meta.id, target: kept }
    toast(t('Saved to {name}', { name: kept.name }), 'success')
    return true
  } catch (e) {
    // the grant was used up or the disk refused it: ask again on the next save
    chosen = null
    toast(failure(e), 'error')
    return false
  }
}

/**
 * ⌘S. The desktop build saves to the location the user chose (asking the first time); the browser
 * build has no file to remember, so it keeps its quick save into the browser storage.
 */
export async function saveNow(): Promise<void> {
  if (!isTauri) {
    await flushSave()
    toast(t('Saved'), 'success')
    return
  }
  await saveToChosen()
}

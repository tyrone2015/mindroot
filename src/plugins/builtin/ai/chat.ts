import { create } from 'zustand'
import { uid } from '../../../core/ids'
import type { MapDoc } from '../../../core/types'
import { t } from '../../../i18n'
import type { PluginContext } from '../../types'
import { beginActivity, shortModel } from './activity'
import { chat, MAP_MAX_TOKENS } from './client'
import { AI_DEFAULTS } from './config'
import { applyAiOps, editMessages, parseEditReply, type ApplySummary, type ChangeDetail, type EditHistoryTurn, type EditStats } from './edit'

export interface ChatTurn {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  /** Set when this turn was a failed AI request. */
  error?: string
  /** The failure is a missing API key; show the Settings button. */
  needsKey?: boolean
  /** The selection at the time the user sent this message. */
  selection?: string[]
  /** True when this turn changed the map. */
  edited?: boolean
  undone?: boolean
  stats?: EditStats
  details?: ChangeDetail[]
  /** Snapshot before the change, kept for manual Undo. */
  before?: MapDoc
  /** The exact map object produced by the change; Undo/Regenerate only apply while it is current. */
  afterDoc?: MapDoc
  /** Operations that were valid but could not be applied (unknown ids, limits, root). */
  skipped?: number
}

interface ChatThread {
  turns: ChatTurn[]
  pending: boolean
}

export const useAiChat = create<{ threads: Record<string, ChatThread> }>(() => ({ threads: {} }))

const EMPTY: ChatThread = { turns: [], pending: false }
const TURN_LIMIT = 80

export function selectThread(mapId: string | null | undefined) {
  return (s: { threads: Record<string, ChatThread> }) => (mapId ? s.threads[mapId] ?? EMPTY : EMPTY)
}

function updateThread(mapId: string, fn: (thread: ChatThread) => ChatThread) {
  useAiChat.setState((s) => ({ threads: { ...s.threads, [mapId]: fn(s.threads[mapId] ?? EMPTY) } }))
}

function appendTurn(mapId: string, turn: ChatTurn) {
  updateThread(mapId, (th) => ({ ...th, turns: [...th.turns, turn].slice(-TURN_LIMIT) }))
}

function replaceTurn(mapId: string, turn: ChatTurn) {
  updateThread(mapId, (th) => ({ ...th, turns: th.turns.map((x) => (x.id === turn.id ? turn : x)) }))
}

function setPending(mapId: string, pending: boolean) {
  updateThread(mapId, (th) => ({ ...th, pending }))
}

function errorText(e: unknown): string {
  const msg = (e instanceof Error ? e.message : String(e ?? '')).trim()
  return (msg || t('The AI did not give a usable answer. Nothing was changed.')).slice(0, 600)
}

/** Replace the whole draft with a snapshot. Used for Undo and for regenerated results. */
function replaceMapDraft(draft: MapDoc, next: MapDoc) {
  for (const key of Object.keys(draft)) delete (draft as unknown as Record<string, unknown>)[key]
  Object.assign(draft, structuredClone(next))
  draft.meta = { ...draft.meta, nodeCount: Object.keys(draft.nodes).length }
}

function historyOf(turns: ChatTurn[], stop: number): EditHistoryTurn[] {
  return turns
    .slice(0, stop)
    .filter((x) => x.role === 'user' || (!x.error && !x.needsKey))
    .map((x) => ({ role: x.role, text: x.text }))
    .filter((x) => x.text.trim())
}

function currentSnapshot(ctx: PluginContext, mapId: string): MapDoc | null {
  const doc = ctx.docs.current()
  if (!doc || doc.meta.id !== mapId) return null
  return doc as MapDoc
}

/**
 * Ask the AI to change the map and apply its operations as one undo step. The user turn appears
 * immediately; a pending assistant turn is added below the conversation while the model works.
 */
export async function sendAiChat(ctx: PluginContext, mapId: string, prompt: string): Promise<void> {
  const text = prompt.trim()
  if (!text) return
  const th = useAiChat.getState().threads[mapId] ?? EMPTY
  if (th.pending) return
  const docAtStart = currentSnapshot(ctx, mapId)
  if (!docAtStart) return

  const userTurn: ChatTurn = {
    id: uid(),
    role: 'user',
    text,
    createdAt: Date.now(),
    selection: ctx.docs.selection().slice(0, 20),
  }
  const history = historyOf(th.turns, th.turns.length)
  appendTurn(mapId, userTurn)
  setPending(mapId, true)

  let activity: ReturnType<typeof beginActivity> | null = null
  try {
    const cfg = await ctx.settings.get(AI_DEFAULTS)
    const key = (await ctx.secrets?.get('apikey'))?.trim() ?? ''
    if (!key) {
      appendTurn(mapId, { id: uid(), role: 'assistant', text: '', createdAt: Date.now(), needsKey: true, error: t('Add your API key in Settings → AI') })
      return
    }
    if (!ctx.net) throw new Error(t('The AI did not give a usable answer. Nothing was changed.'))
    activity = beginActivity(t('Editing the map with AI'), t('Asking {model}', { model: shortModel(cfg.model) }))
    const answer = await chat(cfg, key, editMessages(docAtStart, history, text, userTurn.selection ?? []), ctx.net, MAP_MAX_TOKENS)
    const parsed = parseEditReply(answer)
    if (!parsed) {
      appendTurn(mapId, { id: uid(), role: 'assistant', text: '', createdAt: Date.now(), error: t('The AI did not return usable map changes. Try regenerating.') })
      return
    }
    const current = currentSnapshot(ctx, mapId)
    if (!current || current !== docAtStart) {
      appendTurn(mapId, { id: uid(), role: 'assistant', text: '', createdAt: Date.now(), error: t('The map changed while the AI was working, so its answer was not used') })
      return
    }

    let summary: ApplySummary = { stats: { added: 0, updated: 0, deleted: 0, moved: 0, skipped: 0 }, details: [] }
    let changed = false
    if (parsed.ops.length) {
      const before = structuredClone(docAtStart)
      changed = ctx.docs.edit('AI: edit the map', (draft) => {
        summary = applyAiOps(draft, parsed.ops)
      })
      if (changed) {
        const afterDoc = currentSnapshot(ctx, mapId)
        appendTurn(mapId, {
          id: uid(),
          role: 'assistant',
          text: parsed.reply || t('Changes applied.'),
          createdAt: Date.now(),
          edited: true,
          stats: summary.stats,
          details: summary.details,
          before,
          afterDoc: afterDoc ?? undefined,
        })
        return
      }
    }
    appendTurn(mapId, {
      id: uid(),
      role: 'assistant',
      text: parsed.reply || (summary.stats.skipped ? t('No changes could be applied.') : t('No changes were needed.')),
      createdAt: Date.now(),
      edited: false,
      stats: summary.stats,
      details: summary.details,
      skipped: summary.stats.skipped,
    })
  } catch (e) {
    appendTurn(mapId, { id: uid(), role: 'assistant', text: '', createdAt: Date.now(), error: errorText(e) })
  } finally {
    activity?.end()
    setPending(mapId, false)
  }
}

/**
 * Undo one AI turn by restoring the snapshot taken before it. Only the latest turn can be undone
 * and only while the map is still exactly the one that turn produced (so later manual edits are safe).
 */
export function undoAiTurn(ctx: PluginContext, mapId: string, turnId: string): boolean {
  const th = useAiChat.getState().threads[mapId] ?? EMPTY
  if (th.pending) return false
  const index = th.turns.findIndex((x) => x.id === turnId)
  const turn = th.turns[index]
  if (!turn || turn.role !== 'assistant' || index !== th.turns.length - 1) return false
  if (!turn.edited || turn.undone || !turn.before) return false
  const current = currentSnapshot(ctx, mapId)
  if (!current || current !== turn.afterDoc) return false
  const ok = ctx.docs.edit('AI: undo', (draft) => replaceMapDraft(draft, turn.before!))
  if (!ok) return false
  replaceTurn(mapId, { ...turn, undone: true, afterDoc: undefined })
  return true
}

export function canUndoAiTurn(ctx: PluginContext, mapId: string, turn: ChatTurn, isLast: boolean): boolean {
  if (!isLast || !turn.edited || turn.undone || !turn.before) return false
  return currentSnapshot(ctx, mapId) === turn.afterDoc
}

/**
 * Regenerate the answer to the latest user message. If the old answer changed the map and is still
 * the current state, the old change is reverted first and the request is made against that earlier
 * snapshot, so the new answer replaces the old edit cleanly instead of stacking on top of it.
 */
export async function regenerateAiTurn(ctx: PluginContext, mapId: string, turnId: string): Promise<void> {
  const th = useAiChat.getState().threads[mapId] ?? EMPTY
  if (th.pending) return
  const index = th.turns.findIndex((x) => x.id === turnId)
  const old = th.turns[index]
  const userTurn = th.turns[index - 1]
  if (!old || old.role !== 'assistant' || index !== th.turns.length - 1 || !userTurn || userTurn.role !== 'user') return
  const current = currentSnapshot(ctx, mapId)
  if (!current) return

  let baseDoc: MapDoc
  let revertOld = false
  if (old.edited && !old.undone) {
    if (current !== old.afterDoc || !old.before) return
    baseDoc = structuredClone(old.before)
    revertOld = true
  } else {
    baseDoc = structuredClone(current)
  }
  const history = historyOf(th.turns, index - 1)

  setPending(mapId, true)
  let activity: ReturnType<typeof beginActivity> | null = null
  try {
    const cfg = await ctx.settings.get(AI_DEFAULTS)
    const key = (await ctx.secrets?.get('apikey'))?.trim() ?? ''
    if (!key) {
      replaceTurn(mapId, { ...old, error: t('Add your API key in Settings → AI'), needsKey: true, afterDoc: undefined })
      return
    }
    if (!ctx.net) throw new Error(t('The AI did not give a usable answer. Nothing was changed.'))
    activity = beginActivity(t('Editing the map with AI'), t('Asking {model}', { model: shortModel(cfg.model) }))
    const answer = await chat(cfg, key, editMessages(baseDoc, history, userTurn.text, userTurn.selection ?? []), ctx.net, MAP_MAX_TOKENS)
    const parsed = parseEditReply(answer)
    if (!parsed) throw new Error(t('The AI did not return usable map changes. Try regenerating.'))

    // The map must still be the one we started from; don't clobber manual edits made meanwhile.
    if (currentSnapshot(ctx, mapId) !== current) throw new Error(t('The map changed while the AI was working, so its answer was not used'))

    let summary: ApplySummary = { stats: { added: 0, updated: 0, deleted: 0, moved: 0, skipped: 0 }, details: [] }
    const next = structuredClone(baseDoc)
    if (parsed.ops.length) summary = applyAiOps(next, parsed.ops)
    const applied = summary.stats.added + summary.stats.updated + summary.stats.deleted + summary.stats.moved > 0
    const before = structuredClone(baseDoc)
    let changed = false
    if (applied || revertOld) {
      changed = ctx.docs.edit('AI: regenerate', (draft) => replaceMapDraft(draft, next))
    }
    const afterDoc = changed ? currentSnapshot(ctx, mapId) : null
    replaceTurn(mapId, {
      ...old,
      text: parsed.reply || (applied ? t('Changes applied.') : t('No changes were needed.')),
      error: undefined,
      needsKey: undefined,
      undone: false,
      edited: applied,
      stats: summary.stats,
      details: summary.details,
      before: applied ? before : undefined,
      afterDoc: applied ? afterDoc ?? undefined : undefined,
      skipped: summary.stats.skipped,
      createdAt: Date.now(),
    })
  } catch (e) {
    replaceTurn(mapId, { ...old, error: errorText(e), needsKey: undefined, afterDoc: undefined })
  } finally {
    activity?.end()
    setPending(mapId, false)
  }
}

export function canRegenerateAiTurn(ctx: PluginContext, mapId: string, turn: ChatTurn, isLast: boolean): boolean {
  if (!isLast || turn.role !== 'assistant') return false
  if (!turn.edited || turn.undone) return true
  return currentSnapshot(ctx, mapId) === turn.afterDoc
}

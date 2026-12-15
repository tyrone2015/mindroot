import { useEffect, useRef, useState } from 'react'
import { Loader2, RotateCcw, Send, Settings, Sparkles, Undo2 } from 'lucide-react'
import type { MapDoc } from '../../../core/types'
import { t } from '../../../i18n'
import type { PluginContext } from '../../types'
import { canRegenerateAiTurn, canUndoAiTurn, regenerateAiTurn, selectThread, sendAiChat, undoAiTurn, useAiChat, type ChatTurn } from './chat'

const SUGGESTIONS = [
  'Add three sub-ideas to the selected branch',
  'Make the wording shorter and clearer',
  'Find what is missing and add it',
]

const countLine = (turn: ChatTurn): string => {
  const s = turn.stats
  if (!s) return ''
  const parts: string[] = []
  if (s.added) parts.push(t('Added {count}', { count: s.added }))
  if (s.updated) parts.push(t('Updated {count}', { count: s.updated }))
  if (s.deleted) parts.push(t('Deleted {count}', { count: s.deleted }))
  if (s.moved) parts.push(t('Moved {count}', { count: s.moved }))
  return parts.join(' · ')
}

const detailMark = (kind: string) => (kind === 'add' ? '+' : kind === 'update' ? '✎' : kind === 'delete' ? '−' : '↗')

function TurnView({ ctx, mapId, turn, isLast, busy }: { ctx: PluginContext; mapId: string; turn: ChatTurn; isLast: boolean; busy: boolean }) {
  const showKeyButton = !!turn.needsKey
  if (turn.role === 'user') {
    return (
      <div className="flex justify-end" data-chat-turn="user">
        <div
          className="max-w-[88%] whitespace-pre-wrap break-words rounded-[12px] rounded-br-[4px] px-3 py-2 text-[12.5px] leading-[1.45]"
          style={{ background: 'var(--active)', color: 'var(--ink)' }}
        >
          {turn.text}
        </div>
      </div>
    )
  }
  const details = turn.details ?? []
  const counts = countLine(turn)
  const hasStats = !!turn.stats && (turn.stats.added + turn.stats.updated + turn.stats.deleted + turn.stats.moved > 0)
  const canUndo = !busy && canUndoAiTurn(ctx, mapId, turn, isLast)
  const canRegen = !busy && canRegenerateAiTurn(ctx, mapId, turn, isLast)
  const undoTitle = turn.undone
    ? t('This change was already undone')
    : turn.edited && turn.afterDoc
      ? t('Undo this AI change')
      : t('Only the latest AI change can be undone')
  const regenTitle = isLast && !busy ? t('Ask the AI again for this message') : t('Only the latest answer can be regenerated')
  return (
    <div className="space-y-1.5" data-chat-turn="assistant" data-chat-error={turn.error ? '1' : '0'} data-chat-edited={turn.edited ? '1' : '0'}>
      <div
        className="rounded-[12px] rounded-bl-[4px] border px-3 py-2 text-[12.5px] leading-[1.45]"
        style={{ borderColor: 'var(--line)', background: 'var(--panel-solid)' }}
      >
        {turn.text && <div className="whitespace-pre-wrap break-words">{turn.text}</div>}
        {turn.error && (
          <div role="alert" className={turn.text ? 'mt-1.5' : ''} style={{ color: 'var(--danger)' }}>
            {turn.error}
          </div>
        )}
        {showKeyButton && (
          <button
            className="btn bordered mt-2"
            style={{ fontSize: 11.5, padding: '3px 8px' }}
            onClick={() => ctx.ui.openSettings(ctx.manifest.id)}
          >
            <Settings size={12} /> {t('Open AI settings')}
          </button>
        )}
        {hasStats && (
          <div className="mt-2 space-y-0.5 border-t pt-1.5 text-[11.5px]" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
            {counts && <div className="tabular-nums">{counts}</div>}
            {details.slice(0, 5).map((d, i) => (
              <div key={i} className="flex min-w-0 gap-1.5">
                <span className="shrink-0 tabular-nums" style={{ color: 'var(--accent)' }}>{detailMark(d.kind)}</span>
                <span className="truncate" title={d.text}>{d.text}</span>
              </div>
            ))}
            {details.length > 5 && <div>{t('And {count} more', { count: details.length - 5 })}</div>}
          </div>
        )}
        {!!turn.skipped && (
          <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--danger)' }}>
            {t('Some changes were skipped because they pointed at missing or protected ideas.')}
          </div>
        )}
        {turn.undone && (
          <div className="mt-1.5 text-[11.5px]" style={{ color: 'var(--muted)' }} data-chat-undone="1">{t('Change undone')}</div>
        )}
      </div>
      {(turn.edited || isLast) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {turn.edited && (
            <button
              className="btn bordered"
              style={{ fontSize: 11.5, padding: '3px 8px' }}
              disabled={!canUndo}
              title={undoTitle}
              data-chat-action="undo"
              onClick={() => undoAiTurn(ctx, mapId, turn.id)}
            >
              <Undo2 size={12} /> {t('Undo')}
            </button>
          )}
          {isLast && (
            <button
              className="btn bordered"
              style={{ fontSize: 11.5, padding: '3px 8px' }}
              disabled={!canRegen}
              title={regenTitle}
              data-chat-action="regenerate"
              onClick={() => void regenerateAiTurn(ctx, mapId, turn.id)}
            >
              <RotateCcw size={12} /> {t('Regenerate')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The “AI edit” side-panel tab: a chat that continuously edits the open map. Each answer is applied
 * as one normal undo step and can also be undone or regenerated right here.
 */
export function AiEditChat({ ctx }: { ctx: PluginContext }) {
  const [doc, setDoc] = useState<Readonly<MapDoc> | null>(() => ctx.docs.current())
  const [input, setInput] = useState('')
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const sub = ctx.docs.subscribe((next) => setDoc(next))
    return () => sub.dispose()
  }, [ctx])

  useEffect(() => {
    let alive = true
    if (!ctx.secrets) {
      setHasKey(false)
      return
    }
    const load = () => {
      void ctx.secrets!.get('apikey').then((k) => { if (alive) setHasKey(!!k?.trim()) }).catch(() => { if (alive) setHasKey(false) })
    }
    load()
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [ctx])

  const mapId = doc?.meta.id ?? null
  const thread = useAiChat(selectThread(mapId))
  const turns = thread.turns
  const busy = thread.pending

  useEffect(() => { setInput('') }, [mapId])
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [turns.length, busy, mapId])

  const send = () => {
    const text = input.trim()
    if (!text || busy || !mapId) return
    setInput('')
    void sendAiChat(ctx, mapId, text)
  }

  const pickSuggestion = (text: string) => {
    setInput(text)
    inputRef.current?.focus()
  }

  if (!mapId) return null

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-ai-edit-panel="1">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pb-1.5 pt-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[.06em] text-muted">
          <Sparkles size={12} /> {t('AI chat')}
        </span>
        <button
          className="btn icon"
          title={t('AI settings')}
          aria-label={t('AI settings')}
          onClick={() => ctx.ui.openSettings(ctx.manifest.id)}
        >
          <Settings size={14} />
        </button>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3 pt-1" data-ai-edit-messages="1">
        {turns.length === 0 && !busy && (
          <div className="rounded-[12px] border px-3 py-3 text-[12.5px] leading-[1.5]" style={{ borderColor: 'var(--line)', background: 'var(--panel-solid)' }}>
            <p className="font-medium">{t('Tell the AI how to change this map.')}</p>
            <p className="mt-1 text-muted">
              {t('It applies changes directly and remembers the conversation. Each answer can be undone or regenerated.')}
            </p>
            <div className="mt-2.5 flex flex-col gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  className="btn bordered justify-start text-left"
                  style={{ fontSize: 11.5, padding: '4px 8px', height: 'auto', whiteSpace: 'normal' }}
                  onClick={() => pickSuggestion(t(s))}
                >
                  {t(s)}
                </button>
              ))}
            </div>
            <p className="mt-2.5 text-[11px] text-muted">
              {t('The map text and your messages are sent to the AI service you chose.')}
            </p>
          </div>
        )}

        {turns.map((turn, i) => (
          <TurnView key={turn.id} ctx={ctx} mapId={mapId} turn={turn} isLast={i === turns.length - 1} busy={busy} />
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-[12px] text-muted" role="status" data-ai-edit-pending="1">
            <Loader2 size={13} className="animate-spin" /> {t('AI is changing the map…')}
          </div>
        )}

        {hasKey === false && (
          <div className="rounded-[10px] border px-2.5 py-2 text-[11.5px]" style={{ borderColor: 'var(--line)', background: 'var(--panel-solid)' }} data-ai-edit-nokey="1">
            <p>{t('Add your API key in Settings → AI to use AI edit.')}</p>
            <button
              className="btn bordered mt-1.5"
              style={{ fontSize: 11.5, padding: '3px 8px' }}
              onClick={() => ctx.ui.openSettings(ctx.manifest.id)}
            >
              <Settings size={12} /> {t('Open AI settings')}
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t px-3 pb-3 pt-2" style={{ borderColor: 'var(--line)' }}>
        <textarea
          ref={inputRef}
          className="field resize-none"
          rows={2}
          value={input}
          maxLength={4000}
          disabled={busy}
          placeholder={t('Ask the AI to change the map…')}
          aria-label={t('Message to the AI')}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted">{t('Enter sends · Shift+Enter adds a line')}</span>
          <button
            className="btn primary shrink-0"
            style={{ fontSize: 12, padding: '4px 10px' }}
            disabled={busy || !input.trim() || hasKey === false}
            onClick={send}
            data-ai-edit-send="1"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} {t('Send')}
          </button>
        </div>
      </div>
    </div>
  )
}

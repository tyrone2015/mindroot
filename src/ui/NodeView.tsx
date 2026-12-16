import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, Check, Hash, Link2, Minus, NotebookText, Plus, SquareCheckBig } from 'lucide-react'
import { PLACEHOLDER, type NodeMetrics } from '../core/measure'
import { taskStatusOf } from '../core/tasks'
import type { Box, MindNode } from '../core/types'
import { isRtl, type NodeVisual } from '../core/visual'
import { addChild, addSibling, endEdit, setDraft, useDoc } from '../state/doc'
import { NodeIcon } from './icons'
import { t } from '../i18n'

export interface NodeViewProps {
  node: MindNode
  box: Box
  m: NodeMetrics
  vis: NodeVisual
  /** Side of the node where its children grow; the collapse button sits there. */
  side: 'left' | 'right' | 'up' | 'down'
  selected: boolean
  editing: boolean
  dim: boolean
  /** Part of the path to a tag-filter match: shown a little faded. */
  soft?: boolean
  /** Not revealed yet in a presentation. */
  stepHidden?: boolean
  /** Depth in the map, the central idea is 1. */
  level?: number
  /** Another person who has this idea selected (live collaboration). */
  peer?: { name: string; color: string }
  match: boolean
  dropInto: boolean
  dragging: boolean
  connecting: boolean
  /** The percentage drawn on the ring: a leaf's own value or a parent's calculated average. */
  progress?: number
  /** Whether the 未开始 / 进行中 / 已完成 chip is shown (settings toggle, off by default). */
  showStatus: boolean
}

function NodeViewImpl({ node, box, m, vis, side, selected, editing, dim, soft, stepHidden, level, peer, match, dropInto, dragging, connecting, progress, showStatus }: NodeViewProps) {
  const plain = !vis.fill && !vis.stroke
  const style: CSSProperties = {
    transform: `translate(${box.x}px, ${box.y}px)`,
    width: box.w,
    height: box.h,
    borderRadius: vis.radius,
    color: vis.text,
    border: vis.stroke ? `${vis.strokeWidth}px solid ${vis.stroke}` : undefined,
    background: vis.gradient ? `linear-gradient(135deg, ${vis.gradient[0]}, ${vis.gradient[1]})` : (vis.fill ?? undefined),
    ['--sel' as string]: vis.accent,
    ...(peer ? { outline: `2.5px solid ${peer.color}`, outlineOffset: 3 } : {}),
    font: `${m.fontWeight} ${m.fontSize}px/${m.lineH}px ${m.family}`,
  }
  const cls = ['node', plain && 'plain', selected && 'selected', dim && 'dim', soft && 'soft', stepHidden && 'step-hidden', match && 'match', dropInto && 'drop-into', dragging && 'dragging', connecting && 'connect-target']
    .filter(Boolean)
    .join(' ')
  const textW = box.w - m.padX * 2 - m.iconW - m.badgeW
  const auto = node.children.length > 0
  const tracked = node.done !== undefined || node.due !== undefined || node.progress !== undefined
  const status = taskStatusOf({ progress })
  const statusLabel = status === 'done' ? t('Done') : status === 'in-progress' ? t('In progress') : t('Not started')
  const statusShown = showStatus && (auto ? progress !== undefined : tracked)

  return (
    <div
      className={cls}
      style={style}
      data-node-id={node.id}
      role="treeitem"
      aria-level={level}
      aria-selected={selected}
      aria-expanded={node.children.length ? !node.collapsed : undefined}
      aria-label={node.text.replace(/\s+/g, ' ').trim() || t('New idea')}
    >
      <div style={{ display: 'flex', padding: `${m.padY}px ${m.padX}px 0`, height: m.lines.length * m.lineH }}>
        {node.icon && (
          <span style={{ width: m.iconW, display: 'grid', placeItems: 'center start', height: m.lineH, flex: 'none' }}>
            <NodeIcon icon={node.icon} size={m.fontSize} />
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
          {editing ? (
            <Editor node={node} m={m} width={textW} />
          ) : node.text === '' ? (
            <div className="node-text" style={{ opacity: 0.55, height: m.lineH }}>{t(PLACEHOLDER)}</div>
          ) : (
            m.lines.map((line, i) => (
              <div key={i} className="node-text" dir={isRtl(line) ? 'rtl' : 'ltr'} style={{ height: m.lineH }}>
                {line || '​'}
              </div>
            ))
          )}
        </div>
        {m.badgeW > 0 && (
          <span style={{ width: m.badgeW, flex: 'none', display: 'flex', gap: 2, justifyContent: 'flex-end', alignItems: 'flex-start', height: m.lineH, paddingTop: (m.lineH - 14) / 2 }}>
            {node.notes?.trim() && (
              // role + aria-label (no title): the notes themselves show in the hover card, a
              // native tooltip on top of it would be a second, competing hint.
              <span data-badge="notes" role="img" aria-label={t('Has notes')} style={badge}><NotebookText size={13} /></span>
            )}
            {node.link && (
              <span data-badge="link" title={node.link} style={badge}><Link2 size={13} /></span>
            )}
            {node.checklist?.length ? (
              <span data-badge="check" title={t('Checklist')} style={badge}><SquareCheckBig size={13} /></span>
            ) : null}
            {node.mapLink ? (
              <span data-badge="maplink" title={t('Linked map (click to open)')} style={badge}><ArrowUpRight size={13} /></span>
            ) : null}
            {node.tags?.length ? (
              <span data-badge="tags" title={node.tags.map((tag) => `#${tag}`).join(' ')} style={badge}><Hash size={13} /></span>
            ) : null}
          </span>
        )}
      </div>
      {node.image && (
        <img
          src={node.image.src}
          alt=""
          draggable={false}
          style={{ display: 'block', width: m.imgW, height: m.imgH, margin: '8px auto 0', borderRadius: Math.max(4, vis.radius - 6), objectFit: 'cover', pointerEvents: 'none' }}
        />
      )}
      {vis.underline && (
        <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2.5, borderRadius: 2, background: vis.underline }} />
      )}
      {peer && (
        <span data-peer={peer.name} aria-hidden style={{ position: 'absolute', left: 0, bottom: '100%', marginBottom: 5, padding: '1px 6px', borderRadius: 6, fontSize: 11, fontWeight: 600, lineHeight: '16px', color: '#fff', background: peer.color, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
          {peer.name}
        </span>
      )}
      {/* Leaves: an empty ring starts the task at 25%, a filled one cycles 25 → 50 → 75 → 100 → off.
          Parents: a read-only ring shows the average of their children; no children with a
          percentage means no ring at all. */}
      {auto ? (
        progress !== undefined && (
          <span
            data-auto-progress={node.id}
            className="progress-badge is-auto"
            style={{ left: -10, top: -10 }}
            title={t('Average of {percent}% from child nodes', { percent: progress })}
            aria-label={t('Average of {percent}% from child nodes', { percent: progress })}
          >
            <ProgressRing value={progress} />
            {progress === 100
              ? <Check size={12} strokeWidth={3} aria-hidden="true" style={{ position: 'relative', color: 'var(--accent)' }} />
              : <span className="progress-num" aria-hidden="true">{progress}</span>}
          </span>
        )
      ) : (
        <button
          type="button"
          data-progress={node.id}
          className={progress === undefined ? 'progress-badge is-empty' : 'progress-badge'}
          style={{ left: -10, top: -10 }}
          title={progress === undefined ? t('Set task progress') : t('Progress {percent}% · click to change', { percent: progress })}
          aria-label={progress === undefined ? t('Set task progress') : t('Progress {percent} percent. Click to change.', { percent: progress })}
        >
          <ProgressRing value={progress} />
          {progress === undefined
            ? <Plus size={10} strokeWidth={2.75} aria-hidden="true" style={{ position: 'relative', opacity: 0.8 }} />
            : progress === 100
              ? <Check size={12} strokeWidth={3} aria-hidden="true" style={{ position: 'relative', color: 'var(--accent)' }} />
              : <span className="progress-num" aria-hidden="true">{progress}</span>}
        </button>
      )}
      {statusShown && (
        <span className="status-chip task-status" data-status={status} data-task-status={node.id}>{statusLabel}</span>
      )}
      {node.children.length > 0 && (
        <button
          data-collapse={node.id}
          className={node.collapsed ? 'collapse-dot' : 'collapse-btn'}
          style={{ ['--dotc' as string]: vis.accent, ...buttonPosition(side, box.w, box.h, node.collapsed ? 22 : 20, -6) }}
          aria-label={node.collapsed ? t('Expand ({count} hidden)', { count: node.children.length }) : t('Collapse')}
          title={node.collapsed ? t('Expand (Space)') : t('Collapse (Space)')}
        >
          {node.collapsed ? node.children.length : <Minus size={12} strokeWidth={2.75} />}
        </button>
      )}
    </div>
  )
}

/**
 * Place a `size` px button on `side` of a w x h box. A negative `gap` overlaps the edge, so the
 * pointer can move from the node onto the button without leaving the node's hover area.
 * Expanded and collapsed use the same anchor, so the button does not jump when you click it.
 */
function buttonPosition(side: 'left' | 'right' | 'up' | 'down', w: number, h: number, size: number, gap: number): CSSProperties {
  const mid = (len: number) => len / 2 - size / 2
  switch (side) {
    case 'left': return { left: -size - gap, top: mid(h) }
    case 'up': return { top: -size - gap, left: mid(w) }
    case 'down': return { top: h + gap, left: mid(w) }
    default: return { left: w + gap, top: mid(h) }
  }
}

const badge: CSSProperties = { display: 'grid', placeItems: 'center', width: 16, height: 14, opacity: 0.8 }

/** A small quarter ring that fills up as the task progresses (25, 50 or 75 percent). */
function ProgressRing({ value }: { value?: number }) {
  const r = 8.4
  const c = 2 * Math.PI * r
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="progress-ring">
      <circle cx="10" cy="10" r={r} fill="none" stroke="var(--line-strong)" strokeWidth="2" />
      {value !== undefined && (
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${(c * value) / 100} ${c}`}
          transform="rotate(-90 10 10)"
        />
      )}
    </svg>
  )
}

/** In-place text editor. Its draft text feeds the layout so the node grows while you type. */
function Editor({ node, m, width }: { node: MindNode; m: NodeMetrics; width: number }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(node.text)
  const rtl = isRtl(value)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.select()
  }, [])

  const finish = (then?: 'sibling' | 'child') => {
    const state = useDoc.getState()
    if (state.editingId !== node.id) return
    const text = ref.current?.value ?? value
    if (text.trim() === '' && state.freshId === node.id) return endEdit(null)
    endEdit(text)
    if (then === 'sibling') addSibling()
    if (then === 'child') addChild()
  }

  return (
    <textarea
      ref={ref}
      className="node-edit"
      value={value}
      dir={rtl ? 'rtl' : 'ltr'}
      rows={m.lines.length}
      spellCheck
      lang={rtl ? 'fa' : undefined}
      placeholder={t(PLACEHOLDER)}
      style={{ font: 'inherit', lineHeight: `${m.lineH}px`, height: m.lines.length * m.lineH, width: Math.max(width, 20) }}
      onChange={(e) => {
        setValue(e.target.value)
        setDraft({ id: node.id, text: e.target.value })
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          finish(e.metaKey || e.ctrlKey ? undefined : 'sibling')
        } else if (e.key === 'Tab') {
          e.preventDefault()
          finish(e.shiftKey ? undefined : 'child')
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish()
        }
      }}
      onBlur={() => finish()}
    />
  )
}

export const NodeView = memo(NodeViewImpl)

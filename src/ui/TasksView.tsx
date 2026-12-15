import { useEffect, useMemo } from 'react'
import { ArrowLeft, CalendarClock, CheckCircle2, Circle, Inbox, ListChecks } from 'lucide-react'
import { bucketTasks, setTaskDone, todayString, type MapTask, type TaskBuckets } from '../core/tasks'
import { useDigest } from '../state/digest'
import { mutate, refreshLibrary, useLibrary } from '../state/library'
import { openMap } from '../state/links'
import { goTo, toast, useUi } from '../state/ui'
import { StatusSlot } from './StatusSlot'
import { t } from '../i18n'

/** 未开始 / 进行中 (with its %) / 已完成, derived from the task's progress. */
function TaskStatusChip({ task }: { task: MapTask }) {
  const status = task.status ?? (task.done ? 'done' : task.progress !== undefined ? 'in-progress' : 'not-started')
  const label = status === 'done' ? t('Done') : status === 'in-progress' ? t('In progress') : t('Not started')
  return (
    <span className="status-chip shrink-0" data-status={status}>
      {label}{task.progress !== undefined ? ` ${task.progress}%` : ''}
    </span>
  )
}

/** Every task from every map (nodes with a due date or a done state), grouped by when they are due. */
export function TasksView() {
  const byMap = useDigest((s) => s.byMap)
  const ready = useDigest((s) => s.ready)
  const loaded = useLibrary((s) => s.loaded)
  const showTaskStatus = useUi((s) => s.showTaskStatus)
  useEffect(() => {
    void refreshLibrary()
  }, [])

  const sections: { key: keyof TaskBuckets; title: string; tone?: 'danger' | 'accent' }[] = [
    { key: 'overdue', title: t('Overdue'), tone: 'danger' },
    { key: 'today', title: t('Today'), tone: 'accent' },
    { key: 'week', title: t('Next 7 days') },
    { key: 'later', title: t('Later') },
    { key: 'noDate', title: t('No date') },
    { key: 'done', title: t('Done') },
  ]

  const today = todayString()
  const buckets = useMemo(() => {
    const all: MapTask[] = []
    for (const [mapId, g] of Object.entries(byMap)) for (const task of g.tasks) all.push({ ...task, mapId, mapTitle: g.title })
    return bucketTasks(all, today)
  }, [byMap, today])
  const total = Object.values(buckets).reduce((n, l) => n + l.length, 0)

  const toggle = async (task: MapTask) => {
    try {
      await mutate(task.mapId, (d) => {
        const n = d.nodes[task.nodeId]
        if (n) setTaskDone(n, !task.done)
      })
    } catch (e) {
      toast(t('Could not update the task: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error')
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
        <button className="btn icon" aria-label={t('All maps')} onClick={() => goTo({ name: 'dashboard' })}><ArrowLeft size={17} /></button>
        <h1 className="flex items-center gap-2 text-[15px] font-semibold"><ListChecks size={18} className="text-accent" /> {t('Tasks')}</h1>
        <div className="flex-1" />
        <StatusSlot />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[760px] px-5 py-6">
          {total === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-[var(--line-strong)] px-6 py-16 text-center">
              <Inbox size={34} className="mb-3 text-muted" />
              <p className="text-[14px] font-medium">{ready || loaded ? t('No tasks yet') : t('Reading your maps…')}</p>
              <p className="mt-1 max-w-sm text-[13px] text-muted">{t('Select an idea, open the side panel, and give it a due date or switch on “Track as task”. It shows up here, from every map.')}</p>
            </div>
          ) : (
            sections.map(({ key, title, tone }) =>
              buckets[key].length ? (
                <section key={key} className="mb-7" aria-label={title} data-bucket={key}>
                  <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold" style={{ color: tone === 'danger' ? 'var(--danger)' : undefined }}>
                    {title} <span className="text-[12px] font-normal tabular-nums text-muted">{buckets[key].length}</span>
                  </h2>
                  <ul className="overflow-hidden rounded-xl border border-line">
                    {buckets[key].map((task) => (
                      <li key={`${task.mapId}:${task.nodeId}`} data-task={task.nodeId} className="flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0 hover:bg-hover">
                        <button className="shrink-0 text-muted hover:text-accent" aria-label={task.done ? t('Mark “{text}” not done', { text: task.text }) : t('Mark “{text}” done', { text: task.text })} aria-pressed={task.done} onClick={() => void toggle(task)}>
                          {task.done ? <CheckCircle2 size={19} className="text-accent" /> : <Circle size={19} />}
                        </button>
                        <button className="min-w-0 flex-1 text-left" onClick={() => openMap(task.mapId, task.nodeId)}>
                          <span className={`block truncate text-[14px] ${task.done ? 'text-muted line-through' : ''}`} dir="auto">{task.text}</span>
                          <span className="block truncate text-[12px] text-muted" dir="auto">{task.mapTitle}{task.checklist ? t(' · {done}/{total} checklist', { done: task.checklist.done, total: task.checklist.total }) : ''}</span>
                        </button>
                        {showTaskStatus
                          ? <TaskStatusChip task={task} />
                          : task.progress !== undefined && <span className="shrink-0 text-[12px] tabular-nums text-muted">{task.progress}%</span>}
                        {task.due && (
                          <span className="flex shrink-0 items-center gap-1 text-[12px] tabular-nums" style={{ color: key === 'overdue' ? 'var(--danger)' : 'var(--muted)' }}>
                            <CalendarClock size={13} /> {task.due}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null,
            )
          )}
        </div>
      </main>
    </div>
  )
}

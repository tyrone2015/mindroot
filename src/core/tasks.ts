import { PROGRESS_STEPS, type MapDoc, type MindNode, type NodeProgress } from './types'

export type TaskStatus = 'not-started' | 'in-progress' | 'done'

export interface TaskItem {
  nodeId: string
  text: string
  /** `YYYY-MM-DD`, local calendar day. */
  due?: string
  done: boolean
  progress?: number
  /** Optional so tasks remembered in an older digest still load. */
  status?: TaskStatus
  checklist?: { done: number; total: number }
}

export interface MapTask extends TaskItem {
  mapId: string
  mapTitle: string
}

export interface TaskBuckets {
  overdue: MapTask[]
  today: MapTask[]
  /** Due in the next 7 days (after today). */
  week: MapTask[]
  later: MapTask[]
  noDate: MapTask[]
  done: MapTask[]
}

/** The next step of the progress ring: 25 → 50 → 75 → 100 → none (undefined). */
export function nextProgress(current?: NodeProgress): NodeProgress | undefined {
  const i = current === undefined ? -1 : PROGRESS_STEPS.indexOf(current)
  return i + 1 < PROGRESS_STEPS.length ? PROGRESS_STEPS[i + 1] : undefined
}

/** What the status label says, derived from the percentage (and the older `done` flag). */
export function taskStatusOf(n: { done?: boolean; progress?: number }): TaskStatus {
  if (n.done === true || n.progress === 100) return 'done'
  if (n.progress !== undefined) return 'in-progress'
  return 'not-started'
}

/** The percentage a node shows: its progress, or 100 when only the legacy `done` flag is set. */
export function effectiveProgress(n: { done?: boolean; progress?: NodeProgress }): NodeProgress | undefined {
  if (n.progress !== undefined) return n.progress
  return n.done === true ? 100 : undefined
}

/** Set the percentage and keep `done` in step: 100 % is done, any other step is not done. */
export function setProgress(n: MindNode, p: NodeProgress | undefined): void {
  if (p === undefined) {
    delete n.progress
    n.done = false
  } else {
    n.progress = p
    n.done = p === 100
  }
}

/** Tick or untick a task, moving its percentage with it (done = 100 %, not done = no progress). */
export function setTaskDone(n: MindNode, done: boolean): void {
  if (done) {
    n.done = true
    n.progress = 100
  } else {
    n.done = false
    if (n.progress === 100) delete n.progress
  }
}

/** A real calendar date in `YYYY-MM-DD` form (so `2026-02-30` is not one). */
export function isDueDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

/** Today in the user's local calendar, as `YYYY-MM-DD`. */
export function todayString(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** Calendar arithmetic on date strings (no time zones involved). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/**
 * The percentage shown on every node. A leaf shows its own progress (or 100 % for the legacy
 * `done` flag). A parent is calculated from its children, recursively: the average of the
 * children that have a percentage. A parent whose children have no percentage gets undefined,
 * so it is not marked with a 0 % ring.
 */
export function nodeProgressMap(doc: MapDoc): Map<string, number | undefined> {
  const memo = new Map<string, number | undefined>()
  const visiting = new Set<string>()
  const visit = (id: string): number | undefined => {
    if (memo.has(id)) return memo.get(id)
    const n = doc.nodes[id]
    if (!n || visiting.has(id)) return undefined
    visiting.add(id)
    let value: number | undefined
    if (n.children.length > 0) {
      const values = n.children.map(visit).filter((v): v is number => v !== undefined)
      if (values.length) {
        const avg = values.reduce((sum, v) => sum + v, 0) / values.length
        value = Math.max(0, Math.min(100, Math.round(avg)))
      }
    } else {
      value = effectiveProgress(n)
    }
    visiting.delete(id)
    memo.set(id, value)
    return value
  }
  for (const id of Object.keys(doc.nodes)) visit(id)
  return memo
}

/** Nodes with a due date, a progress ring or a done state. */
export function collectTasks(doc: MapDoc): TaskItem[] {
  const out: TaskItem[] = []
  const progressByNode = nodeProgressMap(doc)
  for (const n of Object.values(doc.nodes)) {
    if (n.due === undefined && n.done === undefined && n.progress === undefined) continue
    const total = n.checklist?.length ?? 0
    const progress = progressByNode.get(n.id)
    out.push({
      nodeId: n.id,
      text: n.text.replace(/\s+/g, ' ').trim() || 'New idea',
      ...(n.due ? { due: n.due } : {}),
      done: progress === 100,
      ...(progress !== undefined ? { progress } : {}),
      status: taskStatusOf({ progress }),
      ...(total ? { checklist: { done: n.checklist!.filter((c) => c.done).length, total } } : {}),
    })
  }
  return out
}

/** Group tasks for the tasks view. `today` is passed in, so the result does not depend on the clock. */
export function bucketTasks(tasks: MapTask[], today: string): TaskBuckets {
  const out: TaskBuckets = { overdue: [], today: [], week: [], later: [], noDate: [], done: [] }
  const weekEnd = addDays(today, 7)
  for (const t of tasks) {
    if (t.done) out.done.push(t)
    else if (!t.due) out.noDate.push(t)
    else if (t.due < today) out.overdue.push(t)
    else if (t.due === today) out.today.push(t)
    else if (t.due <= weekEnd) out.week.push(t)
    else out.later.push(t)
  }
  const cmp = (a: MapTask, b: MapTask) => (a.due ?? '').localeCompare(b.due ?? '') || a.text.localeCompare(b.text) || a.mapTitle.localeCompare(b.mapTitle)
  for (const k of Object.keys(out) as (keyof TaskBuckets)[]) out[k].sort(cmp)
  return out
}

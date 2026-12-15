import type { NodeProgress } from './types'

/**
 * XMind's task-progress markers mapped to the four steps Mindroot draws.
 * XMind has finer steps (12.5 %, 37.5 %, ...) and a paused state; only the ones
 * that match a Mindroot step are imported so a file never shows a wrong value.
 */
const MARKER_TO_PROGRESS: Record<string, NodeProgress> = {
  'task-quarter': 25,
  'task-half': 50,
  'task-3quar': 75,
  'task-done': 100,
}

/** The Mindroot progress a XMind marker stands for, if it is one of our four steps. */
export function progressFromXmindMarker(markerId: string): NodeProgress | undefined {
  return Object.prototype.hasOwnProperty.call(MARKER_TO_PROGRESS, markerId) ? MARKER_TO_PROGRESS[markerId] : undefined
}

const PROGRESS_TO_MARKER: Record<NodeProgress, string> = {
  25: 'task-quarter',
  50: 'task-half',
  75: 'task-3quar',
  100: 'task-done',
}

/** The XMind marker to write for a Mindroot progress value. */
export function xmindMarkerForProgress(progress: NodeProgress): string {
  return PROGRESS_TO_MARKER[progress]
}

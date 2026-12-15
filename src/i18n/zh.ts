import core from './zh-core'
import dashboard from './zh-dashboard'
import editor from './zh-editor'
import overlays from './zh-overlays'
import plugins from './zh-plugins'
import panels from './zh-panels'

/**
 * Simplified Chinese dictionary. Keys are the exact English source strings (see `src/i18n/index.ts`).
 * Split into fragments so each part of the interface can be translated on its own.
 */
export const zh: Record<string, string> = {
  ...core,
  ...dashboard,
  ...editor,
  ...overlays,
  ...plugins,
  ...panels,
}

import { useEffect, useRef, useState } from 'react'
import { autoCheckEnabled, setAutoCheck, updater, useUpdater } from '../io/updater'
import { askConfirm, toast } from '../state/ui'
import { PluginGallery } from './PluginGallery'
import { registerCaptureShortcut } from '../io/captureShortcut'
import { DEFAULT_SHORTCUT, getInboxName, getShortcut, setInboxName, setShortcut } from '../state/capture'
import { Blocks, FolderOpen, Moon, Puzzle, Settings2, Sun, Monitor, X } from 'lucide-react'
import { isMac, isTauri } from '../io/env'
import { getSecretStore, setSecretStore, type SecretStore } from '../io/secretStore'
import { forgetPluginEnabled, setPluginEnabled, useRegistry, type PluginRecord } from '../plugins/host'
import { applyTheme, ui, useUi } from '../state/ui'
import { LOCALES, setLocale, t, useLocale } from '../i18n'
import { Modal } from './Overlays'

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen)
  if (!open) return null
  return <Inner />
}

function Inner() {
  const tab = useUi((s) => s.settingsTab)
  const panels = useRegistry((s) => s.panels)
  const active = tab === 'general' || tab === 'plugins' || panels.some((p) => p.pluginId === tab) ? tab : 'general'
  const nav = (id: string, label: string, icon: React.ReactNode) => (
    <button key={id} onClick={() => ui.setSettings(true, id)} aria-current={active === id ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-[13px] sm:w-full ${active === id ? 'bg-active text-accent' : 'hover:bg-hover'}`}>
      {icon} <span className="truncate">{label}</span>
    </button>
  )
  const panel = panels.find((p) => p.pluginId === active)
  // on a phone the sections are a row that scrolls sideways: keep the open one in view
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
  }, [active])

  return (
    <Modal onClose={() => ui.setSettings(false)} label={t('Settings')} width={860} top="7vh">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="text-[15px] font-semibold">{t('Settings')}</h2>
        <button className="btn icon" aria-label={t('Close')} onClick={() => ui.setSettings(false)}><X size={16} /></button>
      </div>
      <div className="settings-body">
        {/* a phone: one row of tabs that scrolls sideways, so the panel gets the screen; wider: a column */}
        <nav ref={navRef} className="settings-nav flex min-h-0 gap-1 overflow-x-auto border-b border-line p-2 sm:block sm:space-y-0.5 sm:overflow-x-visible sm:overflow-y-auto sm:border-b-0 sm:border-r sm:p-2.5" aria-label={t('Settings sections')}>
          {nav('general', t('General'), <Settings2 size={15} />)}
          {nav('plugins', t('Plugins'), <Blocks size={15} />)}
          {panels.length > 0 && <div className="label hidden px-2.5 pb-1 pt-3 sm:block">{t('Plugin settings')}</div>}
          {panels.map((p) => nav(p.pluginId, p.title, <Puzzle size={15} />))}
        </nav>
        <div className="settings-pane min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-5">
          {active === 'general' && <General />}
          {active === 'plugins' && <Plugins />}
          {panel && (
            <div>
              <h3 className="mb-4 text-[15px] font-semibold">{panel.title}</h3>
              {panel.render()}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function General() {
  const mode = useUi((s) => s.themeMode)
  const locale = useLocale((s) => s.locale)
  const showTaskStatus = useUi((s) => s.showTaskStatus)
  const opts = [['light', t('Light'), Sun], ['dark', t('Dark'), Moon], ['system', t('System'), Monitor]] as const
  return (
    <div className="space-y-6">
      <section>
        <div className="label mb-2">{t('Language')}</div>
        <div className="seg" role="radiogroup" aria-label={t('Language')}>
          {LOCALES.map((l) => (
            <button key={l.id} role="radio" aria-checked={locale === l.id} className={locale === l.id ? 'on' : ''} onClick={() => setLocale(l.id)}>{l.name}</button>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-muted">{t('The language of the interface, menus and messages.')}</p>
      </section>
      <section>
        <div className="label mb-2">{t('Appearance')}</div>
        <div className="seg">
          {opts.map(([id, label, Icon]) => (
            <button key={id} className={mode === id ? 'on' : ''} onClick={() => applyTheme(id)}><Icon size={13} className="mr-1 inline" /> {label}</button>
          ))}
        </div>
      </section>
      <section>
        <div className="label mb-2">{t('Task labels')}</div>
        <label className="flex cursor-pointer items-center gap-2 text-[13px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={showTaskStatus} data-setting="show-task-status"
            onChange={(e) => ui.setShowTaskStatus(e.target.checked)} />
          {t('Show task status labels')}
        </label>
        <p className="mt-2 text-[12.5px] text-muted">{t('Shows the “Not started”, “In progress” and “Done” labels next to tasks. Percentages stay visible when this is off.')}</p>
      </section>
      <section>
        <div className="label mb-2">{t('Keyboard')}</div>
        <button className="btn bordered" onClick={() => { ui.setSettings(false); ui.setHelp(true) }}>{t('Show all shortcuts')}</button>
      </section>
      {isTauri && <UpdateSettings />}
      {isTauri && <CaptureSettings />}
      {isTauri && <SecretSettings />}
    </div>
  )
}

/** Check for a new version, install it, and restart. Updates are signed; anything else is refused. */
function UpdateSettings() {
  const { state, current } = useUpdater()
  const [auto, setAuto] = useState(autoCheckEnabled())
  useEffect(() => {
    void updater.load()
  }, [])
  const busy = state.kind === 'checking' || state.kind === 'downloading'
  return (
    <section>
      <div className="label mb-2">{t('Updates')}</div>
      <p className="mb-2.5 text-[12.5px] text-muted">{t('You have Mindroot {version}.', { version: current || '…' })}</p>
      <div className="flex flex-wrap items-center gap-2.5">
        {state.kind === 'available' ? (
          <button className="btn primary" onClick={() => void updater.install()}>{t('Install version {version}', { version: state.version })}</button>
        ) : state.kind === 'ready' ? (
          <button className="btn primary" onClick={() => void updater.restart()}>{t('Restart to finish the update')}</button>
        ) : (
          <button className="btn bordered" disabled={busy} onClick={() => void updater.check()}>{state.kind === 'checking' ? t('Checking…') : t('Check for updates')}</button>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={auto} onChange={(e) => { setAuto(e.target.checked); setAutoCheck(e.target.checked) }} />
          {t('Check when Mindroot starts')}
        </label>
      </div>
      <div className="mt-2.5 text-[12.5px]" role="status" aria-live="polite" data-testid="update-status">
        {state.kind === 'uptodate' && t('You have the latest version.')}
        {state.kind === 'available' && (
          <div>
            <b>{t('Version {version} is available.', { version: state.version })}</b>
            {state.notes && <p className="mt-1 whitespace-pre-wrap text-muted" dir="auto">{state.notes}</p>}
          </div>
        )}
        {state.kind === 'downloading' && t('Downloading… {percent}%', { percent: state.percent })}
        {state.kind === 'ready' && t('Version {version} is installed. Restart to use it.', { version: state.version })}
        {state.kind === 'error' && <span style={{ color: 'var(--danger)' }}>{state.message}</span>}
      </div>
    </section>
  )
}

/** Where API keys and relay secrets are kept: a private file (no password dialog) or the system keychain. */
function SecretSettings() {
  const [mode, setMode] = useState<SecretStore | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void getSecretStore().then(setMode).catch((e) => setError(String(e instanceof Error ? e.message : e)))
  }, [])
  const change = async (next: SecretStore) => {
    if (next === mode || busy) return
    setBusy(true)
    setError('')
    try {
      await setSecretStore(next)
      setMode(next)
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e))
    } finally {
      setBusy(false)
    }
  }
  const opts: [SecretStore, string][] = [['file', t('App file')], ['keychain', t('System keychain')]]
  return (
    <section>
      <div className="label mb-2">{t('Secret keys')}</div>
      <p className="mb-2.5 text-[12.5px] text-muted">{t('Where Mindroot keeps your API keys and relay secrets. They never go into a map or into Git.')}</p>
      <div className="seg" role="radiogroup" aria-label={t('Place for secret keys')}>
        {opts.map(([id, label]) => (
          <button key={id} role="radio" aria-checked={mode === id} disabled={busy || mode === null} className={mode === id ? 'on' : ''} onClick={() => void change(id)}>{label}</button>
        ))}
      </div>
      <p className="mt-2.5 text-[12.5px] text-muted" role="status" aria-live="polite" data-testid="secret-store-status">
        {error ? <span style={{ color: 'var(--danger)' }}>{error}</span>
          : mode === 'file' ? t('A file in the app data folder that only your user account can read. There is no password dialog.')
          : mode === 'keychain' ? (isMac
            ? t('The macOS keychain. macOS asks for your password after each update of Mindroot, because the app is not signed by Apple yet.')
            : t('The keychain of your system.'))
          : '…'}
      </p>
    </section>
  )
}

/** Quick capture: the system-wide shortcut and the name of the map that collects the notes. */
function CaptureSettings() {
  const [shortcut, setShortcutText] = useState(getShortcut())
  const [inbox, setInbox] = useState(getInboxName())
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const apply = async () => {
    const ok = await registerCaptureShortcut(shortcut.trim() || DEFAULT_SHORTCUT)
    if (ok) {
      setShortcut(shortcut)
      setMsg({ ok: true, text: t('Press {shortcut} anywhere to capture a thought.', { shortcut: shortcut.trim() || DEFAULT_SHORTCUT }) })
    } else {
      await registerCaptureShortcut(getShortcut()) // put the old one back
      setMsg({ ok: false, text: t('That shortcut is not valid or another app uses it. The old one still works.') })
    }
  }
  return (
    <section>
      <div className="label mb-2">{t('Quick capture')}</div>
      <p className="mb-2.5 text-[12.5px] text-muted">{t('A small window opens from anywhere on your computer. Type a thought, press Enter, and it is added to one map.')}</p>
      <div className="grid gap-2.5 sm:grid-cols-[1fr_auto]">
        <label className="text-[12.5px]">
          <span className="mb-1 block text-muted">{t('Shortcut, for example Alt+Shift+Space or CommandOrControl+Shift+N')}</span>
          <input className="field" aria-label={t('Capture shortcut')} value={shortcut} spellCheck={false} onChange={(e) => setShortcutText(e.target.value)} />
        </label>
        <button className="btn bordered self-end" onClick={() => void apply()}>{t('Apply')}</button>
      </div>
      <label className="mt-2.5 block text-[12.5px]">
        <span className="mb-1 block text-muted">{t('Map that collects the notes')}</span>
        <input className="field" aria-label={t('Inbox map name')} dir="auto" value={inbox} onChange={(e) => { setInbox(e.target.value); setInboxName(e.target.value) }} />
      </label>
      {msg && <p className="mt-2 text-[12.5px]" role="status" style={{ color: msg.ok ? undefined : 'var(--danger)' }}>{msg.text}</p>}
    </section>
  )
}

function Plugins() {
  const plugins = useRegistry((s) => s.plugins)
  const [path, setPath] = useState('')
  useEffect(() => {
    if (!isTauri) return
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke<string>('plugins_path').then(setPath).catch(() => {}))
  }, [])
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted">{t('Plugins add commands, status chips and settings. Built-in plugins use the same plugin API as the ones you install.')}</p>
      <ul className="space-y-2">
        {plugins.map((p) => <PluginRow key={p.manifest.id} p={p} />)}
      </ul>
      <PluginGallery />
      {isTauri && (
        <div className="rounded-xl border border-dashed border-[var(--line-strong)] p-3.5 text-[12.5px] text-muted">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-ink"><FolderOpen size={14} /> {t('Install a plugin')}</div>
          {t('Put its folder (with manifest.json and index.js) here, then restart Mindroot:')}
          <code className="mt-1 block break-all text-ink">{path || '…'}</code>
          {t('Installed plugins start switched off. They run with full access to the app, so only enable code you trust.')}
        </div>
      )}
    </div>
  )
}

function PluginRow({ p }: { p: PluginRecord }) {
  const on = p.state === 'active'
  const hasNative = p.manifest.permissions?.includes('native')
  return (
    <li className="flex items-start gap-3 rounded-xl border border-line p-3.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-semibold">{p.manifest.name}</span>
          <span className="text-[11.5px] text-muted">v{p.manifest.version}</span>
          {p.builtin ? <Tag>{t('built-in')}</Tag> : <Tag>{t('installed')}</Tag>}
          {hasNative && <Tag title={t('Can call the app native commands (files, Git)')}>{t('native access')}</Tag>}
        </div>
        {p.manifest.description && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{p.manifest.description}</p>}
        {p.state === 'error' && <p className="mt-1 text-[12.5px] text-danger" role="alert">{t('Could not start: {error}', { error: p.error ?? '' })}</p>}
        {!p.builtin && isTauri && (
          <button className="mt-1.5 text-[12px] text-muted hover:text-ink" onClick={async () => {
            if (!(await askConfirm({ title: t('Remove {name}?', { name: p.manifest.name }), body: t('Its folder is deleted. Restart Mindroot to finish.'), confirmLabel: t('Remove'), danger: true }))) return
            try {
              const { invoke } = await import('@tauri-apps/api/core')
              await invoke('plugin_uninstall', { id: p.manifest.id })
              await forgetPluginEnabled(p.manifest.id) // a plugin installed again later starts switched off
              toast(t('{name} removed. Restart Mindroot to finish.', { name: p.manifest.name }), 'success')
            } catch (e) {
              toast(t('Could not remove it: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error')
            }
          }}>{t('Remove')}</button>
        )}
      </div>
      <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center" title={on ? t('Turn off') : t('Turn on')}>
        <input type="checkbox" role="switch" className="peer sr-only" checked={on} disabled={p.state === 'error' && !p.builtin} onChange={(e) => void setPluginEnabled(p.manifest.id, e.target.checked)} aria-label={t('{name} enabled', { name: p.manifest.name })} />
        <span className="h-5 w-9 rounded-full bg-[var(--line-strong)] transition-colors peer-checked:bg-[var(--accent)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--accent)]" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </label>
    </li>
  )
}

const Tag = ({ children, title }: { children: React.ReactNode; title?: string }) => (
  <span title={title} className="rounded-md bg-hover px-1.5 py-0.5 text-[11px] text-muted">{children}</span>
)

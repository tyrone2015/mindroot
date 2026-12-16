import { isTauri } from './env'

export interface SaveOptions {
  defaultName: string
  extensions: string[]
  label: string
}

/**
 * A place the user chose to save to. On the desktop `token` is the single-use write grant for the
 * chosen path (the path itself never reaches the web view); the browser build downloads the file
 * instead, so it has no token and `name` is only the suggested file name.
 */
export interface SaveTarget {
  name: string
  token: string | null
}

async function toBytes(data: string | Uint8Array | Blob): Promise<Uint8Array> {
  return typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data
}

/**
 * Ask the user where to save. Desktop: the native save dialog gives a one-time write grant for the
 * chosen file. Browser: the download is the dialog, so the target is the default name.
 */
export async function pickSaveTarget(opts: SaveOptions): Promise<SaveTarget | null> {
  if (!isTauri) return { name: opts.defaultName, token: null }
  // The Rust side opens the native save dialog and returns a one-time token for the chosen path.
  // A path can no longer be sent from the web view, so a script (or plugin) cannot write
  // anywhere it likes. Only the file's name comes back, for the "Saved to …" message.
  const { invoke } = await import('@tauri-apps/api/core')
  const grant = await invoke<{ token: string; name: string } | null>('pick_save_path', {
    defaultName: opts.defaultName,
    label: opts.label,
    extensions: opts.extensions,
  })
  return grant ? { name: grant.name, token: grant.token } : null
}

/**
 * Write to a target from `pickSaveTarget`. Returns the target to use for the next write: the
 * desktop build asks for a fresh grant for the same file (`renew`), so an explicit save again
 * (⌘S) writes there without another dialog. The old grant is spent either way.
 */
export async function writeToTarget(target: SaveTarget, data: string | Uint8Array | Blob): Promise<SaveTarget> {
  const bytes = await toBytes(data)

  if (isTauri) {
    if (!target.token) throw new Error('No file was chosen')
    const { invoke } = await import('@tauri-apps/api/core')
    const token = await invoke<string | null>('save_bytes', bytes, { headers: { token: target.token, renew: '1' } })
    return { name: target.name, token: token ?? null }
  }

  const blob = new Blob([bytes as BlobPart])
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = target.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return target
}

/** Save bytes/text to a user-chosen location. Resolves false if the user cancelled. */
export async function saveFile(data: string | Uint8Array | Blob, opts: SaveOptions): Promise<boolean> {
  const target = await pickSaveTarget(opts)
  if (!target) return false
  await writeToTarget(target, data)
  return true
}

/** Open the native file picker (works in the Tauri webview and browsers). */
export function pickFile(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.style.display = 'none'
    input.onchange = () => {
      resolve(Array.from(input.files ?? []))
      input.remove()
    }
    input.oncancel = () => {
      resolve([])
      input.remove()
    }
    document.body.appendChild(input)
    input.click()
  })
}

export function safeFileName(s: string): string {
  return (s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'Mindroot map').slice(0, 80)
}

/** Open a URL in the system browser (Tauri) or a new tab. Only http(s)/mailto are allowed. */
export async function openExternal(url: string) {
  const u = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`
  if (!/^(https?:|mailto:)/i.test(u)) return
  if (isTauri) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(u)
  } else window.open(u, '_blank', 'noopener,noreferrer')
}

/** Read an image file, downscale to fit `max` px, return a data URL + size. */
export async function readImage(file: Blob, max = 1024): Promise<{ src: string; w: number; h: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('Could not read this image'))
      i.src = url
    })
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * k))
    const h = Math.max(1, Math.round(img.naturalHeight * k))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(img, 0, 0, w, h)
    const keepPng = file.type === 'image/png' || file.type === 'image/svg+xml' || file.type === 'image/gif'
    return { src: c.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.86), w, h }
  } finally {
    URL.revokeObjectURL(url)
  }
}

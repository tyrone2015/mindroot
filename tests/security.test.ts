// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderNotes } from '../src/core/mdnotes'
import { docFromOutline, parseOutline, sanitizeDoc } from '../src/core/outline'
import { mergeDocs } from '../src/sync/merge'
import { serializeDoc, parseDocText } from '../src/core/format'

describe('M-01 notes render nothing from a remote host', () => {
  it('drops remote image sources in Markdown', async () => {
    const html = await renderNotes('![x](https://evil.example/pixel.png?leak=1)')
    expect(html).not.toContain('evil.example')
    expect(html).not.toMatch(/<img[^>]+src=/i)
  })

  it('drops <img> with a remote src but keeps an inline data: image', async () => {
    const remote = await renderNotes('<img src="http://192.168.1.1/beacon">')
    expect(remote).not.toContain('192.168.1.1')
    const inline = 'data:image/png;base64,iVBORw0KGgo='
    const ok = await renderNotes(`<img src="${inline}">`)
    expect(ok).toContain(inline)
  })

  it('removes style attributes that fetch a URL', async () => {
    const html = await renderNotes('<div style="background:url(https://evil.example/css.png)">x</div>')
    expect(html).not.toContain('evil.example')
    expect(html).not.toMatch(/url\s*\(/i)
  })

  it('removes svg <image>, <video>, <form> and event handlers', async () => {
    const html = await renderNotes(
      '<svg><image href="https://evil.example/a.png"/></svg>\n\n<video src="https://evil.example/v.mp4"></video>\n\n<form action="https://evil.example/post"><input name="q"></form>\n\n<p onclick="alert(1)">hi</p>',
    )
    expect(html).not.toMatch(/<image/i)
    expect(html).not.toMatch(/<video/i)
    expect(html).not.toMatch(/<form/i)
    expect(html).not.toMatch(/<input/i)
    expect(html).not.toMatch(/onclick/i)
    expect(html).not.toContain('evil.example')
  })

  it('keeps math (KaTeX markup) and normal links working', async () => {
    const html = await renderNotes('Energy $E=mc^2$ and [ok](https://example.com)')
    expect(html).toContain('class="katex"')
    expect(html).toContain('href="https://example.com"')
  })
})

describe('M-01 node images must be inline data URLs with sane sizes', () => {
  const withImage = (image: unknown) => {
    const d = docFromOutline(parseOutline('# Root\n- A'))
    const id = Object.keys(d.nodes)[1]
    ;(d.nodes[id] as any).image = image
    return sanitizeDoc(d)
  }
  const imageOf = (d: ReturnType<typeof sanitizeDoc>) => d.nodes[Object.keys(d.nodes)[1]].image

  it('keeps a data:image/png with valid dimensions', () => {
    const img = { src: 'data:image/png;base64,iVBORw0KGgo=', w: 10, h: 8 }
    expect(imageOf(withImage(img))).toEqual(img)
  })

  it('removes http(s) image sources', () => {
    expect(imageOf(withImage({ src: 'https://evil.example/pixel.png', w: 10, h: 8 }))).toBeUndefined()
  })

  it('removes non-image data URLs and svg data URLs', () => {
    expect(imageOf(withImage({ src: 'data:text/html;base64,PHNjcmlwdD4=', w: 10, h: 8 }))).toBeUndefined()
    expect(imageOf(withImage({ src: 'data:image/svg+xml;base64,PHN2Zz4=', w: 10, h: 8 }))).toBeUndefined()
  })

  it('removes invalid sizes', () => {
    const src = 'data:image/png;base64,iVBORw0KGgo='
    expect(imageOf(withImage({ src, w: 0, h: 8 }))).toBeUndefined()
    expect(imageOf(withImage({ src, w: 10, h: -3 }))).toBeUndefined()
    expect(imageOf(withImage({ src, w: 99999, h: 8 }))).toBeUndefined()
    expect(imageOf(withImage({ src, w: '10', h: 8 }))).toBeUndefined()
  })
})

describe('M-08 deep nesting does not overflow the stack', () => {
  it('sanitizes a very deep outline without throwing', () => {
    let d = docFromOutline(parseOutline('# Root'))
    const root = d.root
    // Build a chain of 2000 nodes directly (no outline parser involved).
    let id = root
    for (let i = 0; i < 2000; i++) {
      const child = `n${i}`
      d.nodes[child] = { id: child, text: `level ${i}`, children: [] } as any
      d.nodes[id].children.push(child)
      id = child
    }
    expect(() => sanitizeDoc(d)).not.toThrow()
    // Depth is cut at the limit, so the result is also shallow enough to serialize.
    const text = serializeDoc(sanitizeDoc(d), () => undefined)
    expect(text.length).toBeGreaterThan(0)
  })
})

describe('M-02/M-08 sync merge refuses prototype keys', () => {
  it('does not pollute Object.prototype through __proto__ records', () => {
    const sample = docFromOutline(parseOutline('# Root\n- A\n- B'))
    const lines = serializeDoc(sample, () => undefined).trim().split('\n')
    const poison = (l: string) => l.replace(/^\{/, '{"__proto__":{"polluted":"yes"},')
    const doc = [poison(lines[0]), ...lines.slice(1).map(poison)].join('\n')
    const parsed = parseDocText(doc)
    expect(() => {
      const r = mergeDocs(null, parsed, parsed)
      expect(({} as any).polluted).toBeUndefined()
      const nodes = Object.values(r.doc.nodes) as any[]
      expect(nodes.length).toBe(3)
      for (const n of nodes) {
        expect(n.polluted).toBeUndefined()
        expect(Object.prototype.hasOwnProperty.call(n, 'polluted')).toBe(false)
        expect([Object.prototype, null]).toContain(Object.getPrototypeOf(n))
      }
    }).not.toThrow()
    expect(({} as any).polluted).toBeUndefined()
  })
})

describe('CSP hardening is committed with the code', () => {
  const conf = readFileSync('src-tauri/tauri.conf.json', 'utf8')
  const csp = (JSON.parse(conf).app?.security?.csp ?? '') as string

  it('does not allow remote images', () => {
    const imgSrc = /img-src([^;]*)/.exec(csp)?.[1] ?? ''
    expect(imgSrc). toContain("'self'")
    expect(imgSrc).toContain('data:')
    expect(imgSrc).not.toMatch(/https:/)
    expect(imgSrc).not.toMatch(/\bhttp:/)
  })

  it('locks down object, base, form and framing', () => {
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
  })

  it('web deploy headers do not allow remote images either', () => {
    const nginx = readFileSync('deploy/web/nginx.conf', 'utf8')
    const caddy = readFileSync('deploy/web/Caddyfile', 'utf8')
    for (const text of [nginx, caddy]) {
      const lines = text.split('\n').filter((l) => /img-src/.test(l))
      for (const line of lines) expect(line).not.toMatch(/img-src[^;"]*https:/)
    }
  })
})

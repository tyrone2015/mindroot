import { beforeEach, describe, expect, it, vi } from 'vitest'
import { branchOutline, expandMessages, generateMessages, MAX_SOURCE_CHARS, selectedRoots, SUMMARY_LABEL_CHARS, summarizeMessages, summarizeSelectionMessages, summaryLabel, summaryNodeMessages } from '../src/plugins/builtin/ai/prompts'
import { buildRequest, chat, MAP_MAX_TOKENS, MAX_MAP_IDEAS, parseAiJson, parseItems, parseResponse, parseTree, type AiConfig } from '../src/plugins/builtin/ai/client'
import { docFromOutline, parseOutline } from '../src/core/outline'
import type { MapDoc } from '../src/core/types'

const openai: AiConfig = { kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1/', model: 'some/model', timeoutMs: 30000 }
const anthropic: AiConfig = { kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-x', timeoutMs: 30000 }
const msgs = [{ role: 'system' as const, content: 'sys' }, { role: 'user' as const, content: 'hi' }]

describe('AI client: requests', () => {
  it('openai-compatible: bearer key, chat path (trailing slash removed), model and messages in the body', () => {
    const r = buildRequest(openai, 'sk-secret', msgs)
    expect(r.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(r.method).toBe('POST')
    expect(r.headers).toMatchObject({ Authorization: 'Bearer sk-secret', 'Content-Type': 'application/json' })
    expect(JSON.parse(r.body!)).toMatchObject({ model: 'some/model', messages: msgs })
    expect(r.timeoutMs).toBe(30000)
  })

  it('anthropic-compatible: x-api-key and version header, system prompt separate, max_tokens set', () => {
    const r = buildRequest(anthropic, 'ak-secret', msgs)
    expect(r.url).toBe('https://api.anthropic.com/v1/messages')
    expect(r.headers).toMatchObject({ 'x-api-key': 'ak-secret', 'anthropic-version': '2023-06-01' })
    expect(r.headers).not.toHaveProperty('Authorization')
    const body = JSON.parse(r.body!)
    expect(body).toMatchObject({ model: 'claude-x', system: 'sys', messages: [{ role: 'user', content: 'hi' }] })
    expect(body.max_tokens).toBeGreaterThan(100)
  })

  it('a base address that already ends in /v1 is not doubled', () => {
    expect(buildRequest({ ...anthropic, baseUrl: 'https://proxy.example/v1' }, 'k', msgs).url).toBe('https://proxy.example/v1/messages')
    expect(buildRequest({ ...openai, baseUrl: 'https://api.openai.com/v1' }, 'k', msgs).url).toBe('https://api.openai.com/v1/chat/completions')
  })

  it('rejects a base address that is not http(s)', () => {
    expect(() => buildRequest({ ...openai, baseUrl: 'ftp://x' }, 'k', msgs)).toThrow(/address/i)
    expect(() => buildRequest({ ...openai, baseUrl: '' }, 'k', msgs)).toThrow(/address/i)
  })
})

describe('AI client: responses', () => {
  it('reads openai-style text, including content given as parts', () => {
    expect(parseResponse('openai', JSON.stringify({ choices: [{ message: { content: 'hello' } }] }))).toBe('hello')
    expect(parseResponse('openai', JSON.stringify({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] }))).toBe('ab')
  })

  it('reads anthropic-style text blocks and skips other block types', () => {
    expect(parseResponse('anthropic', JSON.stringify({ content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'hi ' }, { type: 'text', text: 'there' }] }))).toBe('hi there')
  })

  it('reads a streamed reply (server-sent events) from either format', () => {
    const oa = ['data: {"choices":[{"delta":{"role":"assistant","content":"{\\"te"}}]}', '', 'data: {"choices":[{"delta":{"content":"xt\\":\\"ok\\"}"}}]}', '', 'data: [DONE]', ''].join('\n')
    expect(parseResponse('openai', oa)).toBe('{"text":"ok"}')
    const an = ['event: content_block_delta', 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"hel"}}', '', 'event: content_block_delta', 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}', ''].join('\n')
    expect(parseResponse('anthropic', an)).toBe('hello')
    expect(() => parseResponse('openai', 'data: [DONE]\n')).toThrow(/nothing/)
  })

  it('asks for a normal (not streamed) reply', () => {
    expect(JSON.parse(buildRequest(openai, 'k', msgs).body!).stream).toBe(false)
    expect(JSON.parse(buildRequest(anthropic, 'k', msgs).body!).stream).toBe(false)
  })

  it('an unreadable reply shows its first words (without the key) so the cause can be seen', async () => {
    const html = { request: async () => ({ status: 200, body: '<html><body>Open the dashboard: sk-secret </body></html>' }) }
    const err = (await chat(openai, 'sk-secret', msgs, html).catch((e: unknown) => e)) as Error
    expect(err.message).toMatch(/understand/)
    expect(err.message).toContain('<html>')
    expect(err.message).not.toContain('sk-secret')
    expect(err.message.length).toBeLessThan(260)
  })

  it('an empty or malformed reply is an error, not an empty string', () => {
    expect(() => parseResponse('openai', JSON.stringify({ choices: [] }))).toThrow(/nothing|empty/i)
    expect(() => parseResponse('anthropic', '{"content":[]}')).toThrow(/nothing|empty/i)
    expect(() => parseResponse('openai', 'not json')).toThrow(/understand|reply/i)
  })

  it('chat() returns the text, turns HTTP errors into readable messages, and never puts the key in them', async () => {
    const ok = { request: vi.fn(async () => ({ status: 200, body: JSON.stringify({ choices: [{ message: { content: 'yes' } }] }) })) }
    expect(await chat(openai, 'sk-secret', msgs, ok)).toBe('yes')
    const bad = { request: async () => ({ status: 401, body: JSON.stringify({ error: { message: 'Invalid key sk-secret' } }) }) }
    const err = (await chat(openai, 'sk-secret', msgs, bad).catch((e: unknown) => e)) as Error
    expect(err.message).toMatch(/401/)
    expect(err.message).not.toContain('sk-secret')
    const limited = { request: async () => ({ status: 429, body: 'slow down' }) }
    await expect(chat(openai, 'k', msgs, limited)).rejects.toThrow(/429/)
    await expect(chat(openai, '', msgs, ok)).rejects.toThrow(/key/i)
  })
})

describe('parseAiJson and parseItems', () => {
  it('reads fenced JSON, JSON with prose around it, and nested braces', () => {
    expect(parseAiJson('```json\n{"items":["a","b"]}\n```')).toEqual({ items: ['a', 'b'] })
    expect(parseAiJson('Sure! Here you go: {"text":"a {b} c"} Hope it helps.')).toEqual({ text: 'a {b} c' })
  })

  it('returns null for prose, empty text and broken JSON', () => {
    expect(parseAiJson('I cannot do that.')).toBeNull()
    expect(parseAiJson('')).toBeNull()
    expect(parseAiJson('{"items": [')).toBeNull()
  })

  it('parseItems keeps short non-empty strings, removes duplicates, and caps the list', () => {
    expect(parseItems({ items: [' one ', 'one', '', 5, 'two', 'x'.repeat(400)] })).toEqual(['one', 'two', 'x'.repeat(200)])
    expect(parseItems({ items: Array.from({ length: 30 }, (_, i) => `i${i}`) })).toHaveLength(12)
    expect(parseItems({ text: 'x' })).toBeNull()
    expect(parseItems(null)).toBeNull()
    expect(parseItems({ items: [] })).toBeNull()
  })
})

describe('AI prompts', () => {
  const doc = (): MapDoc => docFromOutline(parseOutline('# Root\n- Secret branch\n  - Hidden leaf\n- Topic\n  - Sub one\n  - Sub two'))
  const id = (d: MapDoc, t: string) => Object.values(d.nodes).find((n) => n.text === t)!.id

  it('sends only the selected branch, not the rest of the map', () => {
    const d = doc()
    const text = JSON.stringify(expandMessages(d, id(d, 'Topic')))
    expect(text).toContain('Topic')
    expect(text).toContain('Sub one')
    expect(text).not.toContain('Secret branch')
    expect(text).not.toContain('Hidden leaf')
  })

  it('includes the path to the node as context (ancestor titles), without sibling branches', () => {
    const d = doc()
    const text = JSON.stringify(expandMessages(d, id(d, 'Sub one')))
    expect(text).toContain('Root')
    expect(text).toContain('Topic')
    expect(text).not.toContain('Sub two')
  })

  it('caps the branch at 200 ideas and says that it was cut', () => {
    const lines = ['# Big', '- Branch']
    for (let i = 0; i < 300; i++) lines.push(`  - leaf ${i}`)
    const d = docFromOutline(parseOutline(lines.join('\n')))
    const out = branchOutline(d, id(d, 'Branch'), 200)
    expect(out.split('\n').filter((l) => l.trim()).length).toBeLessThanOrEqual(201)
    expect(out).toMatch(/more ideas not shown/)
  })

  it('asks for JSON only and for the same language as the map', () => {
    const d = doc()
    const sys = expandMessages(d, id(d, 'Topic'))[0].content
    expect(sys).toMatch(/JSON/)
    expect(sys).toMatch(/same language/i)
  })

  // # Root > Alpha (note) > A1 | Beta > B1 (note) | Gamma > G1
  const tree = () =>
    docFromOutline(parseOutline(['# Root', '- Alpha', '  > Alpha note', '  - A1', '- Beta', '  - B1', '    > B1 note', '- Gamma', '  - G1'].join('\n')))

  it('selectedRoots drops ideas inside another selected idea, repeats and unknown ids, in document order', () => {
    const d = tree()
    expect(selectedRoots(d, [id(d, 'Alpha'), id(d, 'A1')])).toEqual([id(d, 'Alpha')]) // A1 is already part of Alpha
    expect(selectedRoots(d, [id(d, 'G1'), id(d, 'Alpha')])).toEqual([id(d, 'Alpha'), id(d, 'G1')]) // document order, not selection order
    expect(selectedRoots(d, [id(d, 'Beta'), id(d, 'Beta')])).toEqual([id(d, 'Beta')])
    expect(selectedRoots(d, ['no such idea', id(d, 'Beta')])).toEqual([id(d, 'Beta')])
    expect(selectedRoots(d, ['no such idea'])).toEqual([])
  })

  it('one selected idea: summarizeMessages sends the path, the branch outline and its notes', () => {
    const d = tree()
    const [sys, user] = summarizeMessages(d, id(d, 'Beta'))
    expect(sys.content).toMatch(/the selected idea and everything under it/)
    expect(sys.content).not.toMatch(/selected ideas/)
    expect(user.content).toContain('Path from the central idea: Root')
    expect(user.content).toContain('- Beta')
    expect(user.content).toContain('  - B1')
    expect(user.content).toContain('notes: B1 note') // the notes are part of what is summarized
    expect(user.content).not.toContain('Alpha')
  })

  it('several selected ideas: each branch and its notes are sent, and nothing that was not selected', () => {
    const d = tree()
    const [sys, user] = summarizeSelectionMessages(d, [id(d, 'Alpha'), id(d, 'Beta')])
    expect(sys.content).toMatch(/the selected ideas and everything under them/)
    expect(sys.content).toMatch(/JSON/)
    expect(sys.content).toMatch(/same language/i)
    expect(user.content).toContain('### Alpha')
    expect(user.content).toContain('Path from the central idea: Root')
    expect(user.content).toContain('  - A1')
    expect(user.content).toContain('  - B1')
    expect(user.content).toContain('notes: Alpha note')
    expect(user.content).toContain('notes: B1 note')
    expect(user.content).not.toContain('Gamma')
    expect(user.content).not.toContain('G1')
  })

  it('several selected ideas: the 200 idea limit is shared by all branches and the cut is reported', () => {
    const lines = ['# Big', '- First']
    for (let i = 0; i < 150; i++) lines.push(`  - f${i}`)
    lines.push('- Second')
    for (let i = 0; i < 150; i++) lines.push(`  - s${i}`)
    const d = docFromOutline(parseOutline(lines.join('\n')))
    const user = summarizeSelectionMessages(d, [id(d, 'First'), id(d, 'Second')])[1].content
    expect(user.split('\n').filter((l) => l.trim().startsWith('- '))).toHaveLength(200)
    expect(user).toMatch(/more ideas not shown/)
  })

  it('several selected ideas: at most 20 notes are sent and each one is cut short', () => {
    const lines = ['# Root', '- Left']
    for (let i = 0; i < 15; i++) lines.push(`  - left ${i}`)
    lines.push('- Right')
    for (let i = 0; i < 15; i++) lines.push(`  - right ${i}`)
    const d = docFromOutline(parseOutline(lines.join('\n')))
    for (const n of Object.values(d.nodes)) n.notes = `${n.text} ${'x'.repeat(400)}`
    const user = summarizeSelectionMessages(d, [id(d, 'Left'), id(d, 'Right')])[1].content
    const noteLines = user.split('\n').filter((l) => l.trim().startsWith('notes:'))
    expect(noteLines).toHaveLength(20)
    expect(noteLines.every((l) => l.trim().length <= 247)).toBe(true) // 'notes: ' + 240 characters
  })

  it('the summary node prompt asks for one short line over the same selected branches and notes', () => {
    const d = docFromOutline(parseOutline('# Root\n- Alpha\n  - A1\n  - A2\n- Beta\n  - B1'))
    for (const n of Object.values(d.nodes)) if (n.notes === undefined) n.notes = `${n.text} note`
    const [sys, user] = summaryNodeMessages(d, [id(d, 'Alpha'), id(d, 'Beta')])
    expect(sys.content).toContain(`at most ${SUMMARY_LABEL_CHARS} characters`)
    expect(sys.content).toMatch(/one line/i)
    expect(sys.content).toMatch(/no Markdown/i)
    expect(sys.content).toMatch(/the selected ideas and everything under them/)
    expect(user.content).toMatch(/selected ideas and what is under them/)
    expect(user.content).toContain('- A1')
    expect(user.content).toContain('- B1')
    expect(user.content).toContain('notes: A1 note')
    // one idea gets the single wording, its path and only its own branch
    const [sys1, user1] = summaryNodeMessages(d, [id(d, 'Beta')])
    expect(sys1.content).toMatch(/the selected idea and everything under it\b/)
    expect(user1.content).toContain('Path from the central idea: Root')
    expect(user1.content).toContain('- B1')
    expect(user1.content).not.toContain('A1')
  })

  it('summaryLabel makes the answer fit a bracket label: one line, no marks, no quotes, no stop, clipped', () => {
    expect(summaryLabel('  ## Both branches\n summed up!  ')).toBe('Both branches summed up')
    expect(summaryLabel('“Alpha and Beta”.')).toBe('Alpha and Beta')
    expect(summaryLabel('**Alpha** and _Beta_')).toBe('Alpha and Beta')
    expect(summaryLabel('Planning and research of the launch')).toBe('Planning and research') // cut at a word gap
    expect(summaryLabel('Planning and research of the launch').length).toBeLessThanOrEqual(SUMMARY_LABEL_CHARS)
    expect(summaryLabel('一'.repeat(30))).toBe('一'.repeat(SUMMARY_LABEL_CHARS)) // CJK has no gaps: cut as is
    expect(summaryLabel('  *  \n ')).toBe('') // nothing usable is left
    expect(summaryLabel('')).toBe('')
  })
})

describe('AI plugin in the app', async () => {
  const { startPlugins, useRegistry } = await import('../src/plugins/host')
  const { aiPlugin } = await import('../src/plugins/builtin/ai')
  const store = await import('../src/state/doc')
  const T = await import('../src/core/tree')

  const reply = (content: string, status = 200) => vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status }))
  const setup = async (fetchMock: ReturnType<typeof reply>, key = 'sk-test-key') => {
    vi.stubGlobal('fetch', fetchMock)
    useRegistry.setState({ plugins: [], commands: [], status: [], panels: [], importers: [], exporters: [], ready: false })
    await startPlugins([{ builtin: true, plugin: aiPlugin }])
    const d = docFromOutline(parseOutline('# Root\n- Topic\n- Other'))
    store.openDoc(d)
    const topic = Object.values(d.nodes).find((n) => n.text === 'Topic')!.id
    store.select([topic])
    // settings: an OpenRouter-style endpoint; the key goes to the secrets store, never to the settings
    localStorage.setItem('mr.plugin.mindroot.ai', JSON.stringify({ kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'm', timeoutMs: 5000 }))
    sessionStorage.setItem('mr.secret.mindroot.ai.apikey', key)
    const run = (cmd: string) => useRegistry.getState().commands.find((c) => c.id === `mindroot.ai:${cmd}`)!.run()
    return { d, topic, run }
  }
  const settle = () => new Promise((r) => setTimeout(r, 30))

  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.unstubAllGlobals() })

  it('Expand adds the ideas under the selected node as ONE undo step', async () => {
    const { topic, run } = await setup(reply('```json\n{"items":["Idea A","Idea B","Idea C"]}\n```'))
    const before = store.useDoc.getState().past.length
    run('expand')
    await settle()
    const s = store.useDoc.getState()
    expect(s.doc!.nodes[topic].children.map((c) => s.doc!.nodes[c].text)).toEqual(['Idea A', 'Idea B', 'Idea C'])
    expect(s.past.length).toBe(before + 1)
    store.undo()
    expect(store.useDoc.getState().doc!.nodes[topic].children).toHaveLength(0)
  })

  it('a reply that is not JSON, an HTTP error, or a network failure changes nothing and tells the user', async () => {
    for (const f of [reply('I am sorry, I cannot do that.'), reply('{"error":"bad"}', 500), vi.fn(async () => { throw new Error('offline') })]) {
      const { d, run } = await setup(f as never)
      const before = store.useDoc.getState().past.length
      run('expand')
      await settle()
      expect(store.useDoc.getState().past.length).toBe(before)
      expect(Object.keys(store.useDoc.getState().doc!.nodes)).toHaveLength(Object.keys(d.nodes).length)
    }
  })

  it('without an API key nothing is sent', async () => {
    const f = reply('{"items":["x"]}')
    const { run } = await setup(f, '')
    sessionStorage.removeItem('mr.secret.mindroot.ai.apikey')
    run('expand')
    await settle()
    expect(f).not.toHaveBeenCalled()
  })

  it('the request carries only the selected branch and the key in the header', async () => {
    const f = reply('{"items":["x"]}')
    const { run } = await setup(f)
    run('expand')
    await settle()
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test-key')
    expect(String(init.body)).toContain('Topic')
    expect(String(init.body)).not.toContain('Other')
  })

  it('the API key is never written into the plugin settings', async () => {
    const { run } = await setup(reply('{"items":["x"]}'))
    run('expand')
    await settle()
    for (let i = 0; i < localStorage.length; i++) expect(localStorage.getItem(localStorage.key(i)!)).not.toContain('sk-test-key')
  })

  it('Summarize writes Markdown notes on the node; Rewrite changes the text; Find gaps adds tagged ideas', async () => {
    const a = await setup(reply('{"text":"A short summary."}'))
    a.run('summarize')
    await settle()
    const n = store.useDoc.getState().doc!.nodes[a.topic]
    expect(n.notes).toBe('A short summary.')
    expect(n.notesFmt).toBe('md')

    const b = await setup(reply('{"text":"Topic, clearer"}'))
    b.run('rewrite')
    await settle()
    expect(store.useDoc.getState().doc!.nodes[b.topic].text).toBe('Topic, clearer')

    const c = await setup(reply('{"items":["Missing 1","Missing 2"]}'))
    c.run('gaps')
    await settle()
    const doc = store.useDoc.getState().doc!
    const kids = doc.nodes[c.topic].children.map((k) => doc.nodes[k])
    expect(kids.map((k) => k.text)).toEqual(['Missing 1', 'Missing 2'])
    expect(kids.every((k) => k.tags?.includes('ai-gap'))).toBe(true)
    expect(T.orderedIds(doc)).toHaveLength(5)
  })

  it('Summarize with two ideas selected sends one request, writes the notes of the last one, as one undo step', async () => {
    const f = reply('{"text":"Both branches in one summary."}')
    const { d, topic, run } = await setup(f)
    const other = Object.values(d.nodes).find((n) => n.text === 'Other')!.id
    store.commit((x) => {
      T.addChild(x, topic, 'Topic child')
      T.addChild(x, other, 'Other child')
    })
    store.select([topic, other])
    const before = store.useDoc.getState().past.length
    run('summarize')
    await settle()
    const s = store.useDoc.getState()
    expect(f).toHaveBeenCalledTimes(1)
    const body = String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)
    expect(body).toContain('Topic child')
    expect(body).toContain('Other child')
    expect(body).toMatch(/selected ideas and everything under them/)
    expect(s.doc!.nodes[other].notes).toBe('Both branches in one summary.')
    expect(s.doc!.nodes[other].notesFmt).toBe('md')
    expect(s.doc!.nodes[topic].notes).toBeUndefined()
    expect(s.past.length).toBe(before + 1)
  })

  it('Summary node: neighbouring selected ideas get a bracket with the model’s label, as one undo step', async () => {
    const f = reply('{"text":"**Topic and Other** together."}')
    const { d, topic, run } = await setup(f)
    const other = Object.values(d.nodes).find((n) => n.text === 'Other')!.id
    store.commit((x) => void (x.layout = 'right')) // a tree layout keeps the two ideas on one side
    store.select([topic, other])
    const before = store.useDoc.getState().past.length
    run('bracket')
    await settle()
    const s = store.useDoc.getState()
    expect(f).toHaveBeenCalledTimes(1)
    const body = String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)
    expect(body).toContain(`at most ${SUMMARY_LABEL_CHARS} characters`)
    expect(body).toMatch(/selected ideas and everything under them/)
    // the label is drawn on one line beside the bracket, so the marks and the stop are dropped
    expect(s.doc!.summaries).toHaveLength(1)
    expect(s.doc!.summaries![0]).toMatchObject({ parentId: s.doc!.root, from: topic, to: other, label: 'Topic and Other together' })
    expect(s.doc!.nodes[topic].notes).toBeUndefined() // this command adds a node, it does not touch notes
    expect(s.past.length).toBe(before + 1)
    store.undo()
    expect(store.useDoc.getState().doc!.summaries).toBeUndefined()
  })

  it('Summary node: one selected idea gets a bracket over just that idea', async () => {
    const f = reply('{"text":"Everything about Topic"}')
    const { topic, run } = await setup(f)
    run('bracket')
    await settle()
    const s = store.useDoc.getState()
    expect(f).toHaveBeenCalledTimes(1)
    expect(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).toMatch(/selected idea and everything under it\b/)
    expect(s.doc!.summaries).toHaveLength(1)
    expect(s.doc!.summaries![0]).toMatchObject({ from: topic, to: topic, label: 'Everything about Topic' })
  })

  it('Summary node: ideas the mind map puts on both sides of the centre are refused, with the reason said', async () => {
    const f = reply('{"text":"should not be used"}')
    const { d, topic, run } = await setup(f)
    const other = Object.values(d.nodes).find((n) => n.text === 'Other')!.id
    const { useUi } = await import('../src/state/ui')
    const before = store.useDoc.getState().past.length
    store.select([topic, other]) // doc.layout is the two-sided mind map: Topic right, Other left
    run('bracket')
    await settle()
    expect(f).not.toHaveBeenCalled()
    expect(store.useDoc.getState().doc!.summaries).toBeUndefined()
    expect(store.useDoc.getState().past.length).toBe(before)
    expect(useUi.getState().toasts.map((x) => x.text)).toContain(
      'In the Mind map layout the ideas next to the centre stand on both sides, so no bracket can cover these. Select neighbours on the same side, or use the Right tree layout.',
    )
    // the same selection in a tree layout is asked for
    store.commit((x) => void (x.layout = 'right'))
    run('bracket')
    await settle()
    expect(f).toHaveBeenCalledTimes(1)
    expect(store.useDoc.getState().doc!.summaries).toHaveLength(1)
  })

  it('Summary node: the radial layout has no side to hang a bracket on, so nothing is sent', async () => {
    const f = reply('{"text":"should not be used"}')
    const { d, topic, run } = await setup(f)
    const other = Object.values(d.nodes).find((n) => n.text === 'Other')!.id
    const { useUi } = await import('../src/state/ui')
    store.commit((x) => void (x.layout = 'radial'))
    store.select([topic, other])
    run('bracket')
    await settle()
    expect(f).not.toHaveBeenCalled()
    expect(store.useDoc.getState().doc!.summaries).toBeUndefined()
    expect(useUi.getState().toasts.map((x) => x.text)).toContain(
      'The radial layout has no side to hang a summary bracket on. Use the Right tree, Left tree or org chart layout.',
    )
  })

  it('Summary node: a selection that is not neighbouring siblings is refused before anything is sent', async () => {
    const f = reply('{"text":"should not be used"}')
    const { d, topic, run } = await setup(f)
    const other = Object.values(d.nodes).find((n) => n.text === 'Other')!.id
    const { useUi } = await import('../src/state/ui')
    store.commit((x) => void T.addChild(x, d.root, 'Third')) // Topic, Other, Third: Topic and Third are not neighbours
    const third = Object.values(store.useDoc.getState().doc!.nodes).find((n) => n.text === 'Third')!.id
    const before = store.useDoc.getState().past.length
    store.select([topic, third])
    run('bracket')
    await settle()
    expect(f).not.toHaveBeenCalled()
    expect(store.useDoc.getState().doc!.summaries).toBeUndefined()
    expect(store.useDoc.getState().past.length).toBe(before)
    expect(useUi.getState().toasts.map((x) => x.text)).toContain('Select two or more neighbouring siblings for a bracket')

    // a parent together with one of its own children is refused too (they are not siblings)
    store.commit((x) => void T.addChild(x, other, 'Other child'))
    const kid = Object.values(store.useDoc.getState().doc!.nodes).find((n) => n.text === 'Other child')!.id
    store.select([other, kid])
    run('bracket')
    await settle()
    expect(f).not.toHaveBeenCalled()
    expect(store.useDoc.getState().doc!.summaries).toBeUndefined()
  })

  it('if the map is closed or the node is deleted while the model is thinking, the answer is dropped', async () => {
    let release!: () => void
    const slow = vi.fn(() => new Promise<Response>((res) => { release = () => res(new Response(JSON.stringify({ choices: [{ message: { content: '{"items":["late"]}' } }] }))) }))
    const { topic, run } = await setup(slow as never)
    run('expand')
    await settle() // the request is now waiting for the model
    // the header chip says what the AI does while it waits
    const { useActivity } = await import('../src/plugins/builtin/ai/activity')
    expect(useActivity.getState().current).toMatchObject({ title: 'Expanding “Topic”', step: 'asking m' })
    expect(useRegistry.getState().status.map((x) => x.id)).toContain('mindroot.ai:working')
    store.commit((d) => void T.removeNodes(d, [topic]))
    release()
    await settle()
    expect(useActivity.getState().current).toBeNull() // and it goes away when the work ends, also when the answer is dropped
    expect(Object.values(store.useDoc.getState().doc!.nodes).map((x) => x.text)).not.toContain('late')
  })
})

describe('AI: a whole map from a topic or a text', () => {
  it('parseTree keeps a clean tree and counts the ideas', () => {
    const r = parseTree({ title: '  Launch   plan ', children: [{ text: 'Research', children: [{ text: 'Interviews' }, 'Surveys'] }, { title: 'Build' }] })!
    expect(r.tree).toEqual({ text: 'Launch plan', children: [{ text: 'Research', children: [{ text: 'Interviews', children: [] }, { text: 'Surveys', children: [] }] }, { text: 'Build', children: [] }] })
    expect(r.count).toBe(5)
  })

  it('parseTree refuses an answer with no title or no ideas', () => {
    expect(parseTree(null)).toBeNull()
    expect(parseTree({ children: [{ text: 'a' }] })).toBeNull()
    expect(parseTree({ title: 'Alone', children: [] })).toBeNull()
    expect(parseTree({ title: 'Bad kids', children: [{}, { text: '   ' }, 7, null] })).toBeNull()
  })

  it('parseTree drops empty and repeated ideas and never goes over its limits', () => {
    const wide = { title: 'T', children: Array.from({ length: 30 }, (_, i) => ({ text: `b${i}`, children: Array.from({ length: 30 }, (_, j) => ({ text: `c${i}-${j}` })) })) }
    const r = parseTree(wide)!
    expect(r.tree.children).toHaveLength(12)
    expect(r.tree.children.every((c) => c.children.length <= 12)).toBe(true)
    expect(r.count).toBeLessThanOrEqual(MAX_MAP_IDEAS)

    let deep: any = { text: 'leaf' }
    for (let i = 0; i < 30; i++) deep = { text: `level ${i}`, children: [deep] }
    let depth = 0
    for (let n = parseTree({ title: 'T', children: [deep] })!.tree; n.children.length; n = n.children[0]) depth++
    expect(depth).toBe(5)

    const dup = parseTree({ title: 'T', children: [{ text: 'Same' }, { text: 'Same' }, { text: '' }, { text: 'x'.repeat(500) }] })!
    expect(dup.tree.children.map((c) => c.text.length)).toEqual([4, 200])
  })

  it('the request carries only the text the user gave, cut at the limit, and asks for a longer answer', () => {
    const m = generateMessages(`  ${'a'.repeat(MAX_SOURCE_CHARS + 500)}  `)
    expect(m[1]).toEqual({ role: 'user', content: 'a'.repeat(MAX_SOURCE_CHARS) })
    expect(m[0].content).toContain('{"title"')
    expect(JSON.parse(buildRequest(anthropic, 'k', m, MAP_MAX_TOKENS).body!).max_tokens).toBe(MAP_MAX_TOKENS)
    expect(JSON.parse(buildRequest(anthropic, 'k', m).body!).max_tokens).toBe(2048)
  })
})

describe('AI activity for the header chip', async () => {
  const { beginActivity, shortModel, useActivity } = await import('../src/plugins/builtin/ai/activity')

  it('shows the newest task; an older task cannot change or end it', () => {
    const first = beginActivity('First', 'asking')
    const second = beginActivity('Second', 'asking')
    first.step('late step')
    first.end()
    expect(useActivity.getState().current).toMatchObject({ title: 'Second', step: 'asking' })
    second.step('reading the answer')
    expect(useActivity.getState().current!.step).toBe('reading the answer')
    second.end()
    expect(useActivity.getState().current).toBeNull()
  })

  it('an error from the service also ends the activity', async () => {
    const { startPlugins, useRegistry } = await import('../src/plugins/host')
    const { aiPlugin } = await import('../src/plugins/builtin/ai')
    const store = await import('../src/state/doc')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"no"}', { status: 500 })))
    useRegistry.setState({ plugins: [], commands: [], status: [], panels: [], importers: [], exporters: [], ready: false })
    await startPlugins([{ builtin: true, plugin: aiPlugin }])
    const d = docFromOutline(parseOutline('# Root\n- Topic'))
    store.openDoc(d)
    store.select([Object.values(d.nodes).find((n) => n.text === 'Topic')!.id])
    localStorage.setItem('mr.plugin.mindroot.ai', JSON.stringify({ kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'm', timeoutMs: 5000 }))
    sessionStorage.setItem('mr.secret.mindroot.ai.apikey', 'k')
    useRegistry.getState().commands.find((c) => c.id === 'mindroot.ai:expand')!.run()
    await new Promise((r) => setTimeout(r, 30))
    expect(useActivity.getState().current).toBeNull()
  })

  it('the model name in a status line has no provider part', () => {
    expect(shortModel('openai/gpt-4o-mini')).toBe('gpt-4o-mini')
    expect(shortModel('claude-x')).toBe('claude-x')
    expect(shortModel('  ')).toBe('the model')
  })
})

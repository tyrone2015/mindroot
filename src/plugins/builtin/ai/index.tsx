import { Sparkles } from 'lucide-react'
import { t } from '../../../i18n'
import { addChild, bracketable, coveredSiblings, setText, summarize } from '../../../core/tree'
import { computeLayout, summaryProblem } from '../../../core/layout'
import { normalizeTag } from '../../../core/tags'
import type { Plugin, PluginContext } from '../../types'
import { beginActivity, shortModel } from './activity'
import { AiSettings } from './AiSettings'
import { AiStatus } from './AiStatus'
import { chat, MAP_MAX_TOKENS, parseAiJson, parseItems, parseText, parseTree, type ChatMessage } from './client'
import { AI_DEFAULTS } from './config'
import { AiEditChat } from './AiEditChat'
import { expandMessages, gapsMessages, generateMessages, MAX_SOURCE_CHARS, rewriteMessages, selectedRoots, summarizeSelectionMessages, summaryLabel, summaryNodeMessages } from './prompts'

export { AI_DEFAULTS } from './config'

type Task = 'expand' | 'gaps' | 'summarize' | 'bracket' | 'rewrite'

const WORKING = new Set<string>()

async function run(ctx: PluginContext, task: Task) {
  const cfg = await ctx.settings.get(AI_DEFAULTS)
  const key = (await ctx.secrets!.get('apikey')) ?? ''
  if (!key.trim()) {
    ctx.ui.toast(t('Add your API key first (Settings → AI assistant)'), 'error')
    ctx.ui.openSettings()
    return
  }
  const doc = ctx.docs.current()
  const mapId = ctx.docs.openId()
  const sel = ctx.docs.selection()
  // summarizing takes every selected branch; the other tasks take the last selected idea
  const branches = task === 'summarize' || task === 'bracket'
  const targets = branches && doc ? selectedRoots(doc, sel) : sel.slice(-1)
  // The last selected idea (the one the other commands act on) takes the answer; when it sits
  // inside another selected idea only that idea is summarized, so fall back to what was sent.
  const last = sel[sel.length - 1]
  const id = branches && last && doc?.nodes[last] ? last : targets[targets.length - 1]
  if (!doc || !mapId || !id || !doc.nodes[id]) {
    ctx.ui.toast(t('Select an idea first'), 'info')
    return
  }
  // A summary bracket only spans neighbours, and that is worth saying before the model is asked
  if (task === 'bracket') {
    if (!bracketable(doc, sel)) {
      ctx.ui.toast(t('Select two or more neighbouring siblings for a bracket'), 'info')
      return
    }
    // A bracket hangs on one side of the ideas it covers: when the layout gives it no side
    // (a radial map, or the two-sided mind map with the ideas on both sides) say so instead of
    // asking the model for a label that could not be shown.
    const problem = summaryProblem(computeLayout(doc), coveredSiblings(doc, sel))
    if (problem) {
      ctx.ui.toast(t(problem === 'radial'
        ? 'The radial layout has no side to hang a summary bracket on. Use the Right tree, Left tree or org chart layout.'
        : 'In the Mind map layout the ideas next to the centre stand on both sides, so no bracket can cover these. Select neighbours on the same side, or use the Right tree layout.'), 'info')
      return
    }
  }
  if (WORKING.has(mapId)) return ctx.ui.toast(t('The AI is still working on this map'), 'info')
  const messages: ChatMessage[] = branches
    ? (task === 'bracket' ? summaryNodeMessages : summarizeSelectionMessages)(doc, targets)
    : { expand: expandMessages, gaps: gapsMessages, rewrite: rewriteMessages }[task](doc, id)

  const name = (doc.nodes[id].text.replace(/\s+/g, ' ').trim() || t('this idea')).slice(0, 40)
  const verb = { expand: t('Expanding'), gaps: t('Finding gaps under'), summarize: t('Summarizing'), bracket: t('Summarizing'), rewrite: t('Rewriting') }[task]
  const activity = beginActivity(t('{action} “{name}”', { action: verb, name }), t('asking {model}', { model: shortModel(cfg.model) }))
  WORKING.add(mapId)
  try {
    const answer = await chat(cfg, key, messages, ctx.net!)
    // the map may have changed or closed while the model was thinking
    if (ctx.docs.openId() !== mapId || !ctx.docs.current()?.nodes[id]) {
      ctx.ui.toast(t('The map changed while the AI was working, so its answer was not used'), 'info')
      return
    }
    activity.step(t('reading the answer'))
    const json = parseAiJson(answer)
    if (task === 'expand' || task === 'gaps') {
      const items = parseItems(json)
      if (!items) return ctx.ui.toast(t('The AI did not give a usable list. Nothing was changed.'), 'error')
      ctx.docs.edit(task === 'expand' ? t('AI: expand') : t('AI: find gaps'), (d) => {
        for (const text of items) {
          const nid = addChild(d, id, text)
          if (task === 'gaps') d.nodes[nid].tags = [normalizeTag('ai-gap')]
        }
      })
      ctx.ui.toast(t('Added {count} ideas. Undo removes them all.', { count: items.length }), 'success')
    } else {
      const text = parseText(json)
      if (!text) return ctx.ui.toast(t('The AI did not give a usable answer. Nothing was changed.'), 'error')
      if (task === 'bracket') {
        // the bracket label is drawn on one line, so the model's answer is trimmed to fit it
        const label = summaryLabel(text)
        if (!label) return ctx.ui.toast(t('The AI did not give a usable answer. Nothing was changed.'), 'error')
        let made = false
        ctx.docs.edit(t('AI: summary node'), (d) => {
          made = !!summarize(d, targets, label)
        })
        // the bracket has to span the same neighbours, so when the map moved nothing is added
        return made
          ? ctx.ui.toast(t('Summary node added over the neighbouring ideas. Undo removes it.'), 'success')
          : ctx.ui.toast(t('The map changed while the AI was working, so its answer was not used'), 'info')
      }
      ctx.docs.edit(task === 'summarize' ? t('AI: summarize') : t('AI: rewrite'), (d) => {
        if (task === 'summarize') {
          d.nodes[id].notes = text
          d.nodes[id].notesFmt = 'md'
        } else setText(d, id, text)
      })
      ctx.ui.toast(
        task !== 'summarize'
          ? t('Text rewritten. Undo restores it.')
          : targets.length > 1
            ? t('Summary written to the notes of “{name}”.', { name })
            : t('Summary written to the notes.'),
        'success',
      )
    }
  } catch (e) {
    ctx.ui.toast(e instanceof Error ? e.message : String(e), 'error')
  } finally {
    WORKING.delete(mapId)
    activity.end()
  }
}

/** Ask for a topic or a text, then make a new map from the model's answer and open it. */
async function generate(ctx: PluginContext) {
  const cfg = await ctx.settings.get(AI_DEFAULTS)
  const key = (await ctx.secrets!.get('apikey')) ?? ''
  if (!key.trim()) {
    ctx.ui.toast(t('Add your API key first (Settings → AI assistant)'), 'error')
    ctx.ui.openSettings()
    return
  }
  await ctx.ui.prompt({
    title: t('New map with AI'),
    body: t('Type a topic, or paste notes or an article. It is sent to the AI service you set up ({model}). Long text is cut at {chars} characters.', { model: cfg.model, chars: MAX_SOURCE_CHARS.toLocaleString('en') }),
    placeholder: t('For example: Plan a product launch for a mobile app'),
    multiline: true,
    confirmLabel: t('Make the map'),
    submit: async (source, state) => {
      let answer: string
      state.status(t('Asking {model} for the map…', { model: shortModel(cfg.model) }))
      try {
        answer = await chat(cfg, key, generateMessages(source), ctx.net!, MAP_MAX_TOKENS)
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
      if (state.cancelled()) return
      state.status(t('Reading the answer…'))
      const map = parseTree(parseAiJson(answer))
      if (!map) return t('The AI did not give a usable map. Try again, or use a different model.')
      state.status(t('Building the map ({count} ideas)…', { count: map.count }))
      await ctx.library.create(map.tree, { open: true })
      ctx.ui.toast(t('The AI made a map with {count} ideas', { count: map.count }), 'success')
    },
  })
}

export const aiPlugin: Plugin = {
  manifest: {
    id: 'mindroot.ai',
    name: t('AI assistant'),
    version: '1.2.0',
    description: t('Make a new map from a topic or a pasted text. Expand an idea, summarize one or more selected ideas and their branches into notes or as a summary node over neighbouring ideas, find gaps, or rewrite text. Works with a model you choose (OpenAI-compatible or Anthropic-compatible). Only the text you give, the selected branches, or (in the AI edit chat) the current map text is sent.'),
    permissions: ['net', 'secrets'],
  },
  activate(ctx) {
    const cmd = (id: Task, title: string) => ctx.commands.register({ id, title, group: t('AI'), run: () => run(ctx, id) })
    cmd('expand', t('AI: Expand this idea'))
    cmd('gaps', t('AI: Find what is missing under this idea'))
    cmd('summarize', t('AI: Summarize this branch into notes'))
    cmd('bracket', t('AI: Summarize into a summary node'))
    cmd('rewrite', t('AI: Rewrite this idea’s text'))
    ctx.commands.register({ id: 'generate', title: t('AI: New map from a topic or text'), group: t('AI'), run: () => generate(ctx) })
    ctx.newMap.register({ id: 'generate', title: t('Generate with AI'), hint: t('Make a new map from a topic or a pasted text'), icon: <Sparkles size={15} />, run: () => generate(ctx) })
    ctx.status.register({ id: 'working', order: 10, render: () => <AiStatus /> })
    ctx.inspector.registerTab({ id: 'edit', title: t('AI edit'), render: () => <AiEditChat ctx={ctx} /> })
    ctx.settingsPanel.register({ title: t('AI assistant'), render: () => <AiSettings ctx={ctx} /> })
  },
}
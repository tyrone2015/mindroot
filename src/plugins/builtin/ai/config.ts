import type { AiConfig } from './client'

/** Defaults for the AI assistant; used when the user has not changed the settings yet. */
export const AI_DEFAULTS: AiConfig = { kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', timeoutMs: 60_000 }

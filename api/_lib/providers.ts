/**
 * AI provider adapters. Every adapter takes a normalized request and returns raw text.
 * Keys are read from env at call time (comma-separated lists) and never leave the server.
 */
import type { AiImage } from '../../shared/schemas.js'

export interface ProviderRequest {
  system: string
  user: string
  images?: AiImage[]
  json: boolean
  temperature: number
  /** how much the model may "think" before answering: off = fastest, low = a little care (quiz answers, grading) */
  thinking?: 'off' | 'low'
}

export interface Provider {
  name: string
  model: string
  keys: string[]
  vision: boolean
  /** Max characters of document context this provider should receive. */
  contextBudget: number
  call(key: string, req: ProviderRequest, signal: AbortSignal): Promise<string>
  /** Optional: same as call(), but hands over the text piece by piece as the model writes it. */
  stream?(key: string, req: ProviderRequest, signal: AbortSignal, onText: (piece: string) => void): Promise<string>
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status: number,
    /** true → try the next KEY for this model; false → skip to the next model/provider */
    public retryable: boolean,
  ) {
    super(message)
  }
}

export const splitKeys = (v?: string) =>
  (v ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)

export const maskKey = (k: string) => `…${k.slice(-4)}`

/**
 * Key-level problems (rate limit / quota / bad key) → try the next key.
 * Model-level problems (overloaded 503, model removed 404, server errors) → other keys won't help,
 * so move straight to the next model/provider.
 */
function classify(status: number, body: string): ProviderError {
  const quota = /quota|rate.?limit|resource.?exhausted|exceeded/i.test(body)
  const keyLevel = status === 429 || status === 401 || status === 403 || quota
  return new ProviderError(`HTTP ${status}: ${body.slice(0, 240)}`, status, keyLevel)
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal,
  })
  const text = await res.text()
  if (!res.ok) throw classify(res.status, text)
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError('Provider returned non-JSON envelope', 502, true)
  }
}

/** Comma-separated model list from env (plural or legacy singular variable), else defaults. */
const models = (plural: string, singular: string, defaults: string[]) => {
  const list = splitKeys(process.env[plural] || process.env[singular])
  return list.length ? list : defaults
}

/**
 * Gemini's "thinking" can add 10–60 s before a long answer. Older models take a token budget, Gemini 3 a level.
 * If a model rejects the setting we remember that and simply send requests without it.
 */
const noThinkingConfig = new Set<string>()
function thinkingConfig(model: string, level: 'off' | 'low') {
  if (noThinkingConfig.has(model) || /image|lite.*2\.0|gemma/i.test(model)) return undefined
  if (/gemini-3/i.test(model)) return { thinkingLevel: level === 'off' ? 'minimal' : 'low' }
  return { thinkingBudget: level === 'off' ? 0 : 1024 }
}

function gemini(model: string): Provider {
  return {
    name: 'gemini',
    model,
    keys: splitKeys(process.env.GEMINI_API_KEYS),
    vision: true,
    contextBudget: 120_000,
    async call(key, req, signal) {
      const parts: unknown[] = [{ text: req.user }]
      for (const img of req.images ?? []) parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } })
      const send = (thinking?: object) =>
        postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          { 'x-goog-api-key': key },
          {
            systemInstruction: { parts: [{ text: req.system }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: req.temperature,
              ...(req.json ? { responseMimeType: 'application/json' } : {}),
              ...(thinking ? { thinkingConfig: thinking } : {}),
            },
          },
          signal,
        )
      const tc = req.thinking ? thinkingConfig(model, req.thinking) : undefined
      let data
      try {
        data = await send(tc)
      } catch (e) {
        // this model doesn't accept the thinking setting: remember, and ask again without it
        if (!tc || !(e instanceof ProviderError) || e.status !== 400 || !/think/i.test(e.message)) throw e
        noThinkingConfig.add(model)
        data = await send()
      }
      const text: string | undefined = data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? '')
        .join('')
      if (!text) {
        const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'empty response'
        throw new ProviderError(`Gemini returned no text (${reason})`, 502, true)
      }
      return text
    },
    async stream(key, req, signal, onText) {
      const parts: unknown[] = [{ text: req.user }]
      for (const img of req.images ?? []) parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } })
      const tc = req.thinking ? thinkingConfig(model, req.thinking) : undefined
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: req.temperature,
            ...(req.json ? { responseMimeType: 'application/json' } : {}),
            ...(tc ? { thinkingConfig: tc } : {}),
          },
        }),
        signal,
      })
      if (!res.ok || !res.body) {
        const body = await res.text().catch(() => '')
        if (tc && res.status === 400 && /think/i.test(body)) noThinkingConfig.add(model)
        throw classify(res.status, body)
      }
      let full = ''
      let buf = ''
      const decoder = new TextDecoder()
      const reader = res.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          try {
            const ev = JSON.parse(line.slice(5))
            const piece: string = ev?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? ''
            if (piece) {
              full += piece
              onText(piece)
            }
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
      if (!full) throw new ProviderError('Gemini returned no text (stream)', 502, true)
      return full
    },
  }
}

function openAiCompatible(opts: {
  name: string
  baseUrl: string
  model: string
  keys: string[]
  jsonMode: boolean
  contextBudget: number
}): Provider {
  return {
    name: opts.name,
    model: opts.model,
    keys: opts.keys,
    vision: false,
    contextBudget: opts.contextBudget,
    async call(key, req, signal) {
      const data = await postJson(
        `${opts.baseUrl.replace(/\/$/, '')}/chat/completions`,
        { authorization: `Bearer ${key}` },
        {
          model: opts.model,
          temperature: req.temperature,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user },
          ],
          ...(req.json && opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        },
        signal,
      )
      const text: string | undefined = data?.choices?.[0]?.message?.content
      if (!text) throw new ProviderError(`${opts.name} returned no text`, 502, true)
      return text
    },
  }
}

/**
 * Fallback chain, one entry per (provider, model): Gemini models → Groq models → optional extra
 * OpenAI-compatible provider (e.g. Cerebras). Each entry is tried with every key before moving on.
 */
export function getProviders(): Provider[] {
  const list: Provider[] = [
    // "-latest" aliases always point at Google's current model, so they don't break when versions retire.
    ...models('GEMINI_MODELS', 'GEMINI_MODEL', ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash']).map(gemini),
    ...models('GROQ_MODELS', 'GROQ_MODEL', ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile']).map((model) =>
      openAiCompatible({
        name: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        model,
        keys: splitKeys(process.env.GROQ_API_KEYS),
        jsonMode: true,
        contextBudget: 24_000,
      }),
    ),
  ]
  if (process.env.EXTRA_PROVIDER_BASE_URL) {
    for (const model of models('EXTRA_PROVIDER_MODELS', 'EXTRA_PROVIDER_MODEL', ['auto']))
      list.push(
        openAiCompatible({
          name: process.env.EXTRA_PROVIDER_NAME || 'extra',
          baseUrl: process.env.EXTRA_PROVIDER_BASE_URL,
          model,
          keys: splitKeys(process.env.EXTRA_PROVIDER_API_KEYS),
          jsonMode: process.env.EXTRA_PROVIDER_JSON_MODE !== 'false',
          contextBudget: 24_000,
        }),
      )
  }
  return list.filter((p) => p.keys.length > 0)
}

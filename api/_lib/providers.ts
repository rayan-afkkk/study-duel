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
 * Gemini is switched off unless GEMINI_ENABLED=true: the app then runs on Groq (text, pictures-to-text, voice)
 * and the free picture fallbacks. Gemini-only extras (Gemini pictures, videos) are off too.
 */
export const geminiEnabled = () => /^(1|true|yes|on)$/i.test(String(process.env.GEMINI_ENABLED ?? '').trim())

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
  /** the model can read images (sent as data: URLs) */
  vision?: boolean
}): Provider {
  const base = opts.baseUrl.replace(/\/$/, '')
  const body = (req: ProviderRequest, json: boolean, stream = false) => ({
    model: opts.model,
    temperature: req.temperature,
    messages: [
      { role: 'system', content: req.system },
      {
        role: 'user',
        content:
          opts.vision && req.images?.length
            ? [{ type: 'text', text: req.user }, ...req.images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mimeType};base64,${img.data}` } }))]
            : req.user,
      },
    ],
    ...(json ? { response_format: { type: 'json_object' } } : {}),
    ...(stream ? { stream: true } : {}),
  })
  /** some models reject JSON mode (or JSON mode with images): ask again without it */
  const jsonRejected = (e: unknown) => e instanceof ProviderError && e.status === 400 && /response_format|json/i.test(e.message)
  return {
    name: opts.name,
    model: opts.model,
    keys: opts.keys,
    vision: !!opts.vision,
    contextBudget: opts.contextBudget,
    async call(key, req, signal) {
      const send = (json: boolean) => postJson(`${base}/chat/completions`, { authorization: `Bearer ${key}` }, body(req, json), signal)
      const wantJson = req.json && opts.jsonMode
      let data
      try {
        data = await send(wantJson)
      } catch (e) {
        if (!wantJson || !jsonRejected(e)) throw e
        data = await send(false)
      }
      const text: string | undefined = data?.choices?.[0]?.message?.content
      if (!text) throw new ProviderError(`${opts.name} returned no text`, 502, true)
      return text
    },
    async stream(key, req, signal, onText) {
      const open = (json: boolean) =>
        fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify(body(req, json, true)),
          signal,
        })
      const wantJson = req.json && opts.jsonMode
      let res = await open(wantJson)
      if (!res.ok && wantJson && res.status === 400) {
        const why = await res.text().catch(() => '')
        // JSON mode + streaming not allowed here: stream plain text (the prompt still asks for JSON only)
        if (!/response_format|json/i.test(why)) throw classify(400, why)
        res = await open(false)
      }
      if (!res.ok || !res.body) throw classify(res.status, await res.text().catch(() => ''))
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
          if (!line.startsWith('data:') || line === 'data: [DONE]') continue
          try {
            const piece: string = JSON.parse(line.slice(5))?.choices?.[0]?.delta?.content ?? ''
            if (piece) {
              full += piece
              onText(piece)
            }
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
      if (!full) throw new ProviderError(`${opts.name} returned no text (stream)`, 502, true)
      return full
    },
  }
}

/** Voice messages without Gemini: Groq's Whisper speech-to-text. */
export async function groqTranscribe(audio: AiImage, signal?: AbortSignal): Promise<string> {
  const keys = splitKeys(process.env.GROQ_API_KEYS)
  if (!keys.length) throw new ProviderError('No Groq key configured for voice messages (set GROQ_API_KEYS).', 503, false)
  const bytes = Buffer.from(audio.data, 'base64')
  const ext = audio.mimeType.includes('wav') ? 'wav' : audio.mimeType.includes('mp4') || audio.mimeType.includes('m4a') ? 'm4a' : audio.mimeType.includes('ogg') ? 'ogg' : 'webm'
  let last: unknown
  for (const key of keys) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: audio.mimeType }), `voice.${ext}`)
    form.append('model', process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo')
    form.append('response_format', 'json')
    form.append('temperature', '0')
    try {
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal })
      const text = await res.text()
      if (!res.ok) throw classify(res.status, text)
      return String(JSON.parse(text)?.text ?? '').trim()
    } catch (e) {
      last = e
      if (!(e instanceof ProviderError) || !e.retryable) break
    }
  }
  throw last instanceof Error ? last : new Error('Voice transcription failed')
}

/**
 * Fallback chain, one entry per (provider, model): Gemini models (only when GEMINI_ENABLED=true) → Groq models →
 * Groq vision models (photos) → optional extra
 * OpenAI-compatible provider (e.g. Cerebras). Each entry is tried with every key before moving on.
 */
export function getProviders(): Provider[] {
  const list: Provider[] = [
    // "-latest" aliases always point at Google's current model, so they don't break when versions retire.
    ...(geminiEnabled() ? models('GEMINI_MODELS', 'GEMINI_MODEL', ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.5-flash']).map(gemini) : []),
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
    // reading photos of book pages and handwriting, when Gemini is off
    ...models('GROQ_VISION_MODELS', 'GROQ_VISION_MODEL', ['meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-128e-instruct']).map((model) =>
      openAiCompatible({
        name: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        model,
        keys: splitKeys(process.env.GROQ_API_KEYS),
        jsonMode: true,
        contextBudget: 24_000,
        vision: true,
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

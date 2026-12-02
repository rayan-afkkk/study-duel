/**
 * Image generation for the "Picture it" storyboards. Uses the same Gemini keys as the text tasks with Google's
 * image models ("Nano Banana"). Tries every key for a model before moving to the next model.
 * If no model/key works the client falls back to a free keyless image service, so this endpoint failing is OK.
 */
import type { ImageResponse } from '../../shared/schemas.js'
import { maskKey, splitKeys } from './providers.js'

const DEFAULT_MODELS = ['gemini-2.5-flash-image', 'gemini-3-pro-image-preview', 'gemini-2.0-flash-preview-image-generation']
const BUDGET_MS = 55_000
const ATTEMPT_MS = 45_000
const MAX_PROMPT = 2000

// keys that hit a rate limit / quota rest for a while so we don't hammer them
const cooldown = new Map<string, number>()
const COOLDOWN_MS = 5 * 60_000
// models that don't exist (404) or are paid-only on these keys are skipped for a while
const deadModel = new Map<string, number>()

const imageModels = () => {
  const list = splitKeys(process.env.GEMINI_IMAGE_MODELS)
  return list.length ? list : DEFAULT_MODELS
}

type Attempt = { model: string; key: string; error: string }

async function callModel(model: string, key: string, prompt: string, signal: AbortSignal) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    }),
    signal,
  })
  const text = await res.text()
  if (!res.ok) return { error: `HTTP ${res.status}: ${text.slice(0, 200)}`, status: res.status, body: text }
  let data: any
  try {
    data = JSON.parse(text)
  } catch {
    return { error: 'non-JSON response', status: 502, body: '' }
  }
  const parts: any[] = data?.candidates?.[0]?.content?.parts ?? []
  const img = parts.find((p) => p?.inlineData?.data || p?.inline_data?.data)
  const inline = img?.inlineData ?? img?.inline_data
  if (!inline) {
    const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'no image returned'
    return { error: `no image (${reason})`, status: 422, body: '' }
  }
  return { mimeType: String(inline.mimeType ?? inline.mime_type ?? 'image/png'), data: String(inline.data) }
}

export async function runImageRequest(body: unknown): Promise<{ status: number; body: ImageResponse }> {
  const prompt = typeof (body as { prompt?: unknown })?.prompt === 'string' ? (body as { prompt: string }).prompt.trim().slice(0, MAX_PROMPT) : ''
  if (!prompt) return { status: 400, body: { ok: false, error: 'Missing "prompt".' } }
  const keys = splitKeys(process.env.GEMINI_API_KEYS)
  if (!keys.length) return { status: 503, body: { ok: false, error: 'No GEMINI_API_KEYS configured for image generation.' } }

  const started = Date.now()
  const attempts: Attempt[] = []
  const now = Date.now()
  const ordered = [...keys].sort((a, b) => (cooldown.get(a) ?? 0) - (cooldown.get(b) ?? 0))

  for (const model of imageModels()) {
    if ((deadModel.get(model) ?? 0) > now) continue
    let modelUnavailable = 0
    for (const key of ordered) {
      if ((cooldown.get(key + model) ?? 0) > Date.now()) continue
      const left = BUDGET_MS - (Date.now() - started)
      if (left < 3000) return fail(attempts, 'Ran out of time generating the picture.')
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), Math.min(ATTEMPT_MS, left))
      try {
        const r = await callModel(model, key, prompt, ctrl.signal)
        if ('data' in r) {
          console.log(`[image] ok ${model} key ${maskKey(key)} ${Date.now() - started}ms`)
          return { status: 200, body: { ok: true, mimeType: r.mimeType ?? 'image/png', data: r.data!, model, ms: Date.now() - started } }
        }
        attempts.push({ model, key: maskKey(key), error: r.error })
        console.warn(`[image] ${model} key ${maskKey(key)} → ${r.error}`)
        // quota "limit: 0" means this model isn't on this key's (free) plan at all
        if (r.status === 404 || /limit:\s*0\b|not found|not supported|only available/i.test(r.body)) modelUnavailable++
        else if (r.status === 429 || /quota|exhausted|rate/i.test(r.body)) cooldown.set(key + model, Date.now() + COOLDOWN_MS)
        else if (r.status === 400 && /safety|blocked/i.test(r.body)) return fail(attempts, 'The picture was blocked by the safety filter.')
        else if (r.status >= 500 || r.status === 422) break // model-level problem: other keys won't help
      } catch (e) {
        attempts.push({ model, key: maskKey(key), error: (e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message })
        break
      } finally {
        clearTimeout(timer)
      }
      // two keys agreeing the model is unavailable is enough — skip it for a while
      if (modelUnavailable >= 2 || modelUnavailable === keys.length) {
        deadModel.set(model, Date.now() + 30 * 60_000)
        break
      }
    }
  }
  return fail(attempts, 'No image model is available on these Gemini keys right now.')
}

function fail(attempts: Attempt[], error: string): { status: number; body: ImageResponse } {
  return { status: 502, body: { ok: false, error, attempts } }
}

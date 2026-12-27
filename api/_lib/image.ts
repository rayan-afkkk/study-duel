/**
 * Image generation for the "Picture it" storyboards and the chat teacher's drawings. Fallback chain (change the
 * order with IMAGE_PROVIDER_ORDER, e.g. "cloudflare,gemini"):
 *   1. Gemini image models ("Nano Banana") on the same GEMINI_API_KEYS as the text tasks — sharp, labelled
 *      diagrams; needs a paid (billing-enabled) key, free keys are skipped quickly
 *   2. Cloudflare Workers AI (FLUX / SDXL) — every account/token, every model
 * When an account/key hits its limit it rests and the next one is tried. If nothing works the browser
 * falls back to a free keyless image service, so this endpoint failing is OK.
 */
import type { ImageResponse } from '../../shared/schemas.js'
import { geminiEnabled, maskKey, splitKeys } from './providers.js'

const BUDGET_MS = 90_000
const ATTEMPT_MS = 40_000
const MAX_PROMPT = 2000

/**
 * Newest + cheapest first (about $0.034 per picture), then Nano Banana 2, then the legacy model (being shut down).
 * The expensive Pro model ($0.134) is left out; add it with GEMINI_IMAGE_MODELS if wanted.
 */
const GEMINI_DEFAULT_MODELS = ['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image', 'gemini-2.5-flash-image']
const CLOUDFLARE_DEFAULT_MODELS = ['@cf/black-forest-labs/flux-1-schnell', '@cf/bytedance/stable-diffusion-xl-lightning']

type Cred = { id: string; label: string; key: string; account?: string }
type Outcome =
  | { ok: true; mimeType: string; data: string }
  /** kind: 'limit' → rest this credential; 'auth' → credential is broken; 'model' → try next model; 'blocked' → stop */
  | { ok: false; kind: 'limit' | 'auth' | 'model' | 'unavailable' | 'blocked'; error: string }

interface Engine {
  provider: 'cloudflare' | 'gemini'
  model: string
  creds: Cred[]
  call(cred: Cred, prompt: string, signal: AbortSignal): Promise<Outcome>
}

// ---------------------------------------------------------------- credentials

const list = (name: string, fallback: string[] = []) => {
  const v = splitKeys(process.env[name])
  return v.length ? v : fallback
}

/** CLOUDFLARE_ACCOUNTS="accountId:token,accountId:token" and/or CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKENS (or _TOKEN). */
function cloudflareCreds(): Cred[] {
  const out: Cred[] = []
  for (const pair of list('CLOUDFLARE_ACCOUNTS')) {
    const [account, token] = pair.split(':').map((s) => s.trim())
    if (account && token) out.push({ id: `cf:${account}:${token}`, label: `cf ${account.slice(0, 6)} ${maskKey(token)}`, key: token, account })
  }
  const account = (process.env.CLOUDFLARE_ACCOUNT_ID ?? '').trim()
  if (account)
    for (const token of [...list('CLOUDFLARE_API_TOKENS'), ...list('CLOUDFLARE_API_TOKEN')])
      out.push({ id: `cf:${account}:${token}`, label: `cf ${account.slice(0, 6)} ${maskKey(token)}`, key: token, account })
  return out.filter((c, i) => out.findIndex((x) => x.id === c.id) === i)
}

const geminiCreds = (): Cred[] => (geminiEnabled() ? list('GEMINI_API_KEYS') : []).map((k) => ({ id: `gm:${k}`, label: `gemini ${maskKey(k)}`, key: k }))

// ---------------------------------------------------------------- providers

function cloudflare(model: string, creds: Cred[]): Engine {
  return {
    provider: 'cloudflare',
    model,
    creds,
    async call(cred, prompt, signal) {
      const flux = /flux/i.test(model)
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cred.account!)}/ai/run/${model}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cred.key}` },
        body: JSON.stringify(flux ? { prompt, steps: 6 } : { prompt, width: 1024, height: 768, num_steps: 8 }),
        signal,
      })
      const type = res.headers.get('content-type') ?? ''
      // SDXL models answer with the raw image bytes
      if (res.ok && type.startsWith('image/')) return { ok: true, mimeType: type.split(';')[0], data: Buffer.from(await res.arrayBuffer()).toString('base64') }
      const text = await res.text()
      if (res.ok) {
        try {
          const img = JSON.parse(text)?.result?.image
          if (img) return { ok: true, mimeType: 'image/jpeg', data: String(img) }
        } catch {
          /* fall through */
        }
        return { ok: false, kind: 'model', error: `no image in response: ${text.slice(0, 160)}` }
      }
      const err = `HTTP ${res.status}: ${text.slice(0, 220)}`
      // 4006 = daily free allocation of neurons used up; 429 = rate limited
      if (res.status === 429 || /4006|neurons|allocation|rate.?limit|capacity/i.test(text)) return { ok: false, kind: 'limit', error: err }
      if (res.status === 401 || res.status === 403 || /authenticat|10000/i.test(text)) return { ok: false, kind: 'auth', error: err }
      if (/nsfw|flagged|safety/i.test(text)) return { ok: false, kind: 'blocked', error: err }
      if (res.status === 404 || /no such model|not found/i.test(text)) return { ok: false, kind: 'unavailable', error: err }
      return { ok: false, kind: 'model', error: err }
    },
  }
}

function gemini(model: string, creds: Cred[]): Engine {
  return {
    provider: 'gemini',
    model,
    creds,
    async call(cred, prompt, signal) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cred.key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
        signal,
      })
      const text = await res.text()
      if (!res.ok) {
        const err = `HTTP ${res.status}: ${text.slice(0, 220)}`
        // quota "limit: 0" means this model isn't on this key's (free) plan at all
        if (res.status === 404 || /limit:\s*0\b|not found|not supported|only available/i.test(text)) return { ok: false, kind: 'unavailable', error: err }
        if (res.status === 429 || /quota|exhausted|rate/i.test(text)) return { ok: false, kind: 'limit', error: err }
        if (res.status === 401 || res.status === 403 || /API key not valid/i.test(text)) return { ok: false, kind: 'auth', error: err }
        if (res.status === 400 && /safety|blocked/i.test(text)) return { ok: false, kind: 'blocked', error: err }
        return { ok: false, kind: 'model', error: err }
      }
      let data: any
      try {
        data = JSON.parse(text)
      } catch {
        return { ok: false, kind: 'model', error: 'non-JSON response' }
      }
      const parts: any[] = data?.candidates?.[0]?.content?.parts ?? []
      const inline = parts.map((p) => p?.inlineData ?? p?.inline_data).find((x) => x?.data)
      if (!inline) {
        const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'no image returned'
        return { ok: false, kind: 'model', error: `no image (${reason})` }
      }
      return { ok: true, mimeType: String(inline.mimeType ?? inline.mime_type ?? 'image/png'), data: String(inline.data) }
    },
  }
}

export function imageEngines(): Engine[] {
  const cf = cloudflareCreds()
  const gm = geminiCreds()
  const byProvider = {
    gemini: list('GEMINI_IMAGE_MODELS', GEMINI_DEFAULT_MODELS).map((m) => gemini(m, gm)),
    cloudflare: list('CLOUDFLARE_IMAGE_MODELS', CLOUDFLARE_DEFAULT_MODELS).map((m) => cloudflare(m, cf)),
  }
  const order = list('IMAGE_PROVIDER_ORDER', ['gemini', 'cloudflare']).filter((p): p is keyof typeof byProvider => p in byProvider)
  for (const p of Object.keys(byProvider) as (keyof typeof byProvider)[]) if (!order.includes(p)) order.push(p)
  return order.flatMap((p) => byProvider[p]).filter((e) => e.creds.length > 0)
}

// ---------------------------------------------------------------- runner

/** credential (or credential+model) → time it may be used again */
const resting = new Map<string, number>()
/** provider → the most recent reason it failed (kept so later requests can still explain why it's resting) */
const lastReason = new Map<string, string>()
const LIMIT_REST_MS = 30 * 60_000
const AUTH_REST_MS = 6 * 60 * 60_000
const UNAVAILABLE_REST_MS = 60 * 60_000

type Attempt = { model: string; key: string; error: string }

export async function runImageRequest(body: unknown): Promise<{ status: number; body: ImageResponse }> {
  const prompt = typeof (body as { prompt?: unknown })?.prompt === 'string' ? (body as { prompt: string }).prompt.trim().slice(0, MAX_PROMPT) : ''
  if (!prompt) return { status: 400, body: { ok: false, error: 'Missing "prompt".' } }
  const engines = imageEngines()
  if (!engines.length) return { status: 503, body: { ok: false, error: 'No image API keys configured (Cloudflare or Gemini).' } }

  const started = Date.now()
  const attempts: Attempt[] = []
  const free = (k: string) => (resting.get(k) ?? 0) <= Date.now()

  for (const e of engines) {
    const name = `${e.provider}/${e.model}`
    if (!free(name)) continue
    let unavailable = 0
    for (const cred of e.creds) {
      // a Cloudflare limit is per account (all models share the neurons); a Gemini quota is per key+model
      const limitKey = e.provider === 'cloudflare' ? cred.id : `${cred.id}|${e.model}`
      if (!free(cred.id) || !free(limitKey)) continue
      const left = BUDGET_MS - (Date.now() - started)
      if (left < 3000) return fail(attempts, 'Ran out of time generating the picture.')
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), Math.min(ATTEMPT_MS, left))
      let r: Outcome
      try {
        r = await e.call(cred, prompt, ctrl.signal)
      } catch (err) {
        r = { ok: false, kind: 'model', error: (err as Error).name === 'AbortError' ? 'timeout' : (err as Error).message }
      } finally {
        clearTimeout(timer)
      }
      if (r.ok) {
        console.log(`[image] ok ${name} ${cred.label} ${Date.now() - started}ms`)
        return { status: 200, body: { ok: true, mimeType: r.mimeType, data: r.data, model: name, ms: Date.now() - started } }
      }
      attempts.push({ model: name, key: cred.label, error: r.error })
      lastReason.set(e.provider, `${e.model}: ${r.error}`)
      console.warn(`[image] ${name} ${cred.label} → ${r.error}`)
      if (r.kind === 'blocked') return fail(attempts, 'The picture was blocked by the safety filter. Try "New picture".')
      if (r.kind === 'limit') resting.set(limitKey, Date.now() + LIMIT_REST_MS)
      else if (r.kind === 'auth') resting.set(cred.id, Date.now() + AUTH_REST_MS)
      else if (r.kind === 'model') break // overloaded/timeout: other credentials won't help this model
      else if (r.kind === 'unavailable') {
        // "limit: 0" = this KEY has no access (a free key); the model is gone only when it says not found
        if (!/404|not found|not supported/i.test(r.error)) resting.set(limitKey, Date.now() + UNAVAILABLE_REST_MS)
        else if (++unavailable >= Math.min(2, e.creds.length)) {
          resting.set(name, Date.now() + UNAVAILABLE_REST_MS)
          break
        }
      }
    }
  }
  return fail(attempts, `No image model is available right now. ${explain(engines)}`)
}

/** One plain line per provider saying why it couldn't draw. */
function explain(engines: Engine[]) {
  const why = (provider: 'cloudflare' | 'gemini', label: string, missing: string) => {
    if (!engines.some((e) => e.provider === provider)) return `${label}: not set up (${missing}).`
    const reason = lastReason.get(provider)
    return `${label}: ${reason ? short(reason) : 'resting after an earlier error'}.`
  }
  return [
    why('cloudflare', 'Cloudflare', 'add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKENS in Vercel, then redeploy'),
    why('gemini', 'Gemini', 'no GEMINI_API_KEYS'),
  ].join(' ')
}
const short = (s: string) => s.replace(/\s+/g, ' ').slice(0, 260)

function fail(attempts: Attempt[], error: string): { status: number; body: ImageResponse } {
  return { status: 502, body: { ok: false, error, attempts } }
}

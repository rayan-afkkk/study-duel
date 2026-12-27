/**
 * Frontend AI client. Calls the /api/ai serverless function (never a provider directly),
 * and caches every generated result in IndexedDB so the same content is never generated twice.
 */
import type { AiImage, AiResponse, AiTask, TaskDataMap } from '@shared/schemas'
import { db, getDocContext } from './db'
import { hash, sleep } from './utils'

export class AiError extends Error {
  constructor(
    message: string,
    public attempts?: { provider: string; key: string; error: string }[],
    /** HTTP status from /api/ai (0 = never reached it) */
    public status = 0,
    /** retrying won't help (bad request, too large, no keys configured, offline) */
    public permanent = false,
    /** the original server message, for diagnostics */
    public detail = message,
  ) {
    super(message)
    this.name = 'AiError'
  }
}

/** Where the serverless API lives. Empty = same origin (Vercel / `npm run dev`). Set VITE_API_BASE_URL when the
 *  frontend is hosted elsewhere (e.g. Lovable) and the API is deployed on Vercel. */
const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')

/** Turn server/provider errors into something a student understands. */
export function friendlyAiError(raw: string): string {
  if (/No AI provider configured/i.test(raw)) return "AI isn't set up on this website yet (no API keys). The demo chapter still works offline."
  if (/No vision-capable|No AI that can read pictures/i.test(raw)) return 'Reading photos needs an AI key (Groq) that isn’t set up yet.'
  if (/All AI providers failed|out of time|overloaded|exhausted|quota|rate.?limit/i.test(raw))
    return 'The AI is very busy right now (too many students studying!). Please try again in a minute.'
  if (/invalid data|not valid JSON|invalid JSON/i.test(raw)) return 'The AI gave a jumbled answer. Please try again.'
  if (/too large|payload|413/i.test(raw)) return 'That is too big to send to the AI. Try a smaller file or fewer pages.'
  return raw
}

const CLIENT_TIMEOUT_MS = 150_000

async function callAiOnce<T extends AiTask>(task: T, payload: Record<string, unknown>, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new AiError("You're offline. Connect to the internet to use the AI (your saved chapters still work).", undefined, 0, true)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), CLIENT_TIMEOUT_MS)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  let res: Response
  try {
    res = await fetch(`${API_BASE}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task, payload }),
      signal: ctrl.signal,
    })
  } catch (e) {
    if (signal?.aborted) throw e
    if (ctrl.signal.aborted) throw new AiError('The AI took too long to answer. Please try again.', undefined, 0, false, 'client timeout')
    throw new AiError("Can't reach StudyDuel's AI. Check your internet connection and try again.", undefined, 0, false, (e as Error).message)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
  let json: AiResponse<TaskDataMap[T]>
  try {
    json = await res.json()
  } catch {
    const raw =
      res.status === 404
        ? 'The AI server is not running here. Use `npm run dev` or deploy to Vercel (see README).'
        : res.status === 413
          ? 'payload too large (413)'
          : `The AI server returned an unexpected response (${res.status}).`
    throw new AiError(friendlyAiError(raw), undefined, res.status, res.status === 404 || res.status === 413, raw)
  }
  if (!json.ok) {
    const permanent = res.status === 400 || res.status === 413 || /No AI provider configured|No vision-capable|No AI that can read pictures/i.test(json.error)
    throw new AiError(friendlyAiError(json.error), json.attempts, res.status, permanent, json.error)
  }
  return json
}

/**
 * Call /api/ai (no caching). A busy/flaky moment is retried once automatically — but only when the first try
 * failed quickly, so a student never waits through two long timeouts.
 */
export async function callAi<T extends AiTask>(
  task: T,
  payload: Record<string, unknown> & { images?: AiImage[] },
  opts: { signal?: AbortSignal; retries?: number } = {},
) {
  const retries = opts.retries ?? 1
  for (let attempt = 0; ; attempt++) {
    const started = Date.now()
    try {
      return await callAiOnce(task, payload, opts.signal)
    } catch (e) {
      const err = e as AiError
      const quick = Date.now() - started < 25_000
      if (opts.signal?.aborted || !(err instanceof AiError) || err.permanent || attempt >= retries || !quick) throw e
      await sleep(2500 * (attempt + 1))
    }
  }
}

/**
 * Like callAi, but the answer arrives while the AI is still writing: `onText` gets the growing answer text
 * (used by the chat). If streaming isn't possible (old browser, network hiccup) it quietly uses callAi.
 */
export async function callAiStream<T extends AiTask>(
  task: T,
  payload: Record<string, unknown>,
  onText: (text: string) => void,
  opts: { signal?: AbortSignal } = {},
): Promise<AiResponse<TaskDataMap[T]> & { ok: true }> {
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new AiError("You're offline. Connect to the internet to use the AI (your saved chapters still work).", undefined, 0, true)
  if (typeof ReadableStream === 'undefined' || typeof TextDecoder === 'undefined') return callAi(task, payload, opts)
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  opts.signal?.addEventListener('abort', onAbort)
  // give up on the stream if it goes quiet for too long
  let idle = setTimeout(() => ctrl.abort(), 60_000)
  const poke = () => {
    clearTimeout(idle)
    idle = setTimeout(() => ctrl.abort(), 60_000)
  }
  let text = ''
  try {
    const res = await fetch(`${API_BASE}/api/ai-stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ task, payload }),
      signal: ctrl.signal,
    })
    if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      poke()
      buf += decoder.decode(value, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        const ev = JSON.parse(line) as { type: string; text?: string; status?: number; body?: AiResponse<TaskDataMap[T]> }
        if (ev.type === 'delta' && ev.text) onText((text += ev.text))
        else if (ev.type === 'reset') onText((text = ''))
        else if (ev.type === 'done' && ev.body) {
          const body = ev.body
          if (body.ok) return body
          const status = ev.status ?? 502
          const permanent = status === 400 || status === 413 || /No AI provider configured|No vision-capable|No AI that can read pictures/i.test(body.error)
          throw new AiError(friendlyAiError(body.error), body.attempts, status, permanent, body.error)
        }
      }
    }
    throw new Error('stream ended early')
  } catch (e) {
    if (opts.signal?.aborted) throw e
    if (e instanceof AiError) throw e
    // streaming failed (not the AI): ask the normal way
    if (text) onText('')
    return callAi(task, payload, opts)
  } finally {
    clearTimeout(idle)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  return `{${Object.keys(v as object)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
    .join(',')}}`
}

export const cacheKey = (task: AiTask, docId: string, params: Record<string, unknown> = {}) =>
  `${task}:${docId}:${hash(stableStringify(params))}`

/**
 * The AI sometimes cites pages that don't exist (e.g. "Page 4" in a 1-page chapter). Drop those so every
 * "Page X" badge opens a real page. Applies to page / pages / citations anywhere in a result.
 */
export function fixPages<T>(data: T, pageCount: number | undefined): T {
  if (!pageCount || pageCount < 1) return data
  const ok = (p: unknown) => typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= pageCount
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (!v || typeof v !== 'object') return v
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) {
      if (k === 'page' && (typeof x === 'number' || x == null)) out[k] = ok(x) ? x : null
      else if (k === 'pages' && Array.isArray(x) && x.every((p) => typeof p === 'number')) out[k] = [...new Set(x.filter(ok))]
      else if (k === 'citations' && Array.isArray(x)) out[k] = x.filter((c) => !c || typeof c !== 'object' || !('page' in c) || ok((c as { page?: unknown }).page)).map(walk)
      else out[k] = walk(x)
    }
    return out
  }
  return walk(data) as T
}

const pageCountOf = async (docId: string) => (await db.documents.get(docId))?.pageCount

export async function getCached<T extends AiTask>(task: T, docId: string, params: Record<string, unknown> = {}) {
  const row = await db.aiCache.get(cacheKey(task, docId, params))
  const data = row?.data as TaskDataMap[T] | undefined
  return data ? fixPages(data, await pageCountOf(docId)) : undefined
}

export async function putCached(task: AiTask, docId: string, params: Record<string, unknown>, data: unknown) {
  await db.aiCache.put({ key: cacheKey(task, docId, params), task, docId, createdAt: Date.now(), data })
}

const inflight = new Map<string, Promise<unknown>>()

/**
 * Generate (or load from cache) a task result for a document.
 * `params` are the settings that change the output (language, difficulty, board…) and form the cache key.
 */
export async function generate<T extends AiTask>(
  task: T,
  opts: { docId: string; params?: Record<string, unknown>; extra?: Record<string, unknown>; force?: boolean; context?: boolean },
): Promise<TaskDataMap[T]> {
  const params = opts.params ?? {}
  const key = cacheKey(task, opts.docId, params)
  if (!opts.force) {
    const cached = await getCached(task, opts.docId, params)
    if (cached) return cached
    const running = inflight.get(key)
    if (running) return running as Promise<TaskDataMap[T]>
  }
  const p = (async () => {
    const context = opts.context === false ? undefined : await getDocContext(opts.docId)
    const res = await callAi(task, { ...params, ...opts.extra, context })
    const data = fixPages(res.data, await pageCountOf(opts.docId))
    await putCached(task, opts.docId, params, data)
    return data
  })()
  inflight.set(key, p)
  try {
    return await p
  } finally {
    inflight.delete(key)
  }
}

/**
 * Short educational videos with Google's Gemini Omni video model (Gemini API "Interactions" endpoint).
 * Making a video takes a minute or more, so it works in three steps:
 *   start(prompt)      → POST /v1beta/interactions (background: true) → a job id
 *   status(job)        → GET  /v1beta/interactions/{id}               → running | done | failed
 *   part(job, i)       → the finished video arrives inline (base64) and can be bigger than one serverless
 *                        response allows, so it's handed to the browser in pieces
 * Needs a billing-enabled Gemini key (the free tier can't make videos). The key never leaves the server.
 */
import { maskKey, splitKeys } from './providers.js'

const BASE = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const DEFAULT_MODELS = ['gemini-omni-1.2-flash', 'gemini-omni-1.1-flash']
/** base64 characters per piece (multiple of 4); ~2.2 MB of video, well under Vercel's 4.5 MB response limit */
const CHUNK = Math.max(4, Math.floor((Number(process.env.VIDEO_CHUNK_CHARS) || 3_000_000) / 4) * 4)
const MAX_PROMPT = 1500

const keys = () => splitKeys(process.env.GEMINI_API_KEYS)
const models = () => {
  const v = splitKeys(process.env.GEMINI_VIDEO_MODELS)
  return v.length ? v : DEFAULT_MODELS
}
const seconds = () => Math.min(10, Math.max(3, Math.round(Number(process.env.VIDEO_SECONDS) || 6)))
const resolution = () => (['360p', '720p', '1080p'].includes(String(process.env.VIDEO_RESOLUTION)) ? String(process.env.VIDEO_RESOLUTION) : '720p')

type R = { status: number; body: Record<string, unknown> }
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { ok: false, error, ...extra } })

/** A job id the browser can hold: which key started it (its position) + Google's interaction id. */
const encodeJob = (keyIndex: number, id: string) => `${keyIndex}.${id}`
function decodeJob(job: unknown): { key: string; id: string } | null {
  if (typeof job !== 'string') return null
  const m = /^(\d{1,2})\.([A-Za-z0-9_\-/.]{4,300})$/.exec(job)
  if (!m) return null
  const key = keys()[Number(m[1])]
  return key ? { key, id: m[2].replace(/^interactions\//, '') } : null
}

async function google(url: string, key: string, init: RequestInit = {}, ms = 25_000) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', accept: 'application/json', 'x-goog-api-key': key, ...(init.headers ?? {}) }, signal: ctrl.signal })
    const text = await res.text()
    let json: any = null
    try {
      json = JSON.parse(text)
    } catch {
      /* not JSON */
    }
    return { res, text, json }
  } finally {
    clearTimeout(t)
  }
}

export async function startVideo(body: unknown): Promise<R> {
  const prompt = typeof (body as { prompt?: unknown })?.prompt === 'string' ? (body as { prompt: string }).prompt.trim().slice(0, MAX_PROMPT) : ''
  if (!prompt) return fail(400, 'Missing "prompt".')
  const list = keys()
  if (!list.length) return fail(503, 'No Gemini API key configured.')
  const attempts: string[] = []
  for (const model of models()) {
    for (let k = 0; k < list.length; k++) {
      const { res, text, json } = await google(BASE, list[k], {
        method: 'POST',
        body: JSON.stringify({
          model,
          input: [{ type: 'text', text: prompt }],
          response_format: { type: 'video', aspect_ratio: '16:9', resolution: resolution(), duration: `${seconds()}s` },
          generation_config: { video_config: { task: 'text_to_video' } },
          background: true,
          store: true,
        }),
      }).catch((e) => ({ res: null, text: (e as Error).message, json: null }))
      const id = json?.id ?? json?.name
      if (res?.ok && typeof id === 'string') {
        console.log(`[video] started ${model} key ${maskKey(list[k])} → ${id}`)
        return { status: 200, body: { ok: true, job: encodeJob(k, id), model } }
      }
      const err = `${model} key ${maskKey(list[k])}: HTTP ${res?.status ?? 0} ${text.slice(0, 200)}`
      attempts.push(err)
      console.warn(`[video] ✗ ${err}`)
      // the prompt was refused: no other key or model will help
      if (/safety|blocked|prohibited|policy/i.test(text)) return fail(422, 'That video was blocked by the safety filter. Try describing it differently.', { attempts })
      // model doesn't exist (any more) → next model; anything else (free key, quota) → next key
      if (res?.status === 404 || /not found|is not supported/i.test(text)) break
    }
  }
  const paidHint = attempts.some((a) => /billing|paid|free.?tier|limit:\s*0|permission|PERMISSION_DENIED/i.test(a))
  return fail(502, paidHint ? 'Videos need a Gemini key with billing turned on.' : 'Could not start the video right now. Please try again in a minute.', { attempts })
}

/** Find the finished video in an interaction (inline data, or a link to download with the key). */
function findVideo(json: any): { data?: string; uri?: string; mimeType: string } | null {
  const pools: any[] = [...(json?.steps ?? []).flatMap((s: any) => s?.content ?? []), ...(json?.outputs ?? []), ...(json?.output ?? [])]
  for (const c of pools) {
    const v = c?.type === 'video' ? c : c?.video ?? null
    if (!v) continue
    const data = v.data ?? v.inline_data?.data ?? v.inlineData?.data
    const uri = v.uri ?? v.file_uri ?? v.fileUri ?? v.url
    if (data || uri) return { data, uri, mimeType: v.mime_type ?? v.mimeType ?? 'video/mp4' }
  }
  return null
}

const DONE = /^(completed|succeeded|done)$/i
const FAILED = /^(failed|cancel+ed|expired|incomplete|error)$/i

async function fetchJob(job: { key: string; id: string }) {
  return google(`${BASE}/${encodeURIComponent(job.id)}`, job.key, {}, 50_000)
}

/** running | done (with how many pieces to download) | failed */
export async function videoStatus(jobParam: unknown): Promise<R> {
  const job = decodeJob(jobParam)
  if (!job) return fail(400, 'Unknown video job.')
  const { res, text, json } = await fetchJob(job).catch((e) => ({ res: null, text: (e as Error).message, json: null }))
  if (!res?.ok || !json) {
    if (res?.status === 404) return { status: 200, body: { ok: true, state: 'failed', error: 'This video expired. Ask for it again.' } }
    return fail(502, `Could not check the video (${res?.status ?? 'network'}): ${text.slice(0, 160)}`)
  }
  const st = String(json.status ?? json.state ?? '').toLowerCase()
  if (json.error?.message || FAILED.test(st)) {
    const reason = json.errors?.[0]?.message ?? json.error?.message ?? st
    const blocked = /safety|blocked|policy/i.test(String(reason))
    return { status: 200, body: { ok: true, state: 'failed', error: blocked ? 'That video was blocked by the safety filter.' : `The video could not be made (${String(reason).slice(0, 120)}).` } }
  }
  const video = findVideo(json)
  if (DONE.test(st) || video) {
    if (!video) return { status: 200, body: { ok: true, state: 'failed', error: 'The video finished but came back empty. Try again.' } }
    if (video.data) return { status: 200, body: { ok: true, state: 'done', mimeType: video.mimeType, parts: Math.max(1, Math.ceil(video.data.length / CHUNK)) } }
    return { status: 200, body: { ok: true, state: 'done', mimeType: video.mimeType, parts: 1, linked: true } }
  }
  return { status: 200, body: { ok: true, state: 'running' } }
}

/** One piece of the finished video, as raw bytes. */
export async function videoPart(jobParam: unknown, partParam: unknown): Promise<{ status: number; bytes?: Buffer; mimeType?: string; body?: Record<string, unknown> }> {
  const job = decodeJob(jobParam)
  const part = Number(partParam)
  if (!job || !Number.isInteger(part) || part < 0) return fail(400, 'Bad request.')
  const { res, json } = await fetchJob(job).catch(() => ({ res: null, json: null }))
  const video = res?.ok ? findVideo(json) : null
  if (!video) return fail(404, 'Video not ready.')
  if (video.data) {
    const slice = video.data.slice(part * CHUNK, (part + 1) * CHUNK)
    if (!slice) return fail(404, 'No such part.')
    return { status: 200, bytes: Buffer.from(slice, 'base64'), mimeType: video.mimeType }
  }
  // a download link instead of inline data: fetch it with the key (follows redirects)
  const dl = await fetch(video.uri!, { headers: { 'x-goog-api-key': job.key }, redirect: 'follow' })
  if (!dl.ok) return fail(502, `Download failed (${dl.status}).`)
  return { status: 200, bytes: Buffer.from(await dl.arrayBuffer()), mimeType: video.mimeType }
}

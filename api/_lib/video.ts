/**
 * Short educational videos on the Gemini API. Two kinds of model, tried in order (GEMINI_VIDEO_MODELS):
 *   • Veo ("veo-…")            POST /v1beta/models/{model}:predictLongRunning → operation → video file link
 *   • Gemini Omni ("gemini-omni-…")  POST /v1beta/interactions (background) → interaction → video inline (base64)
 * Default: Veo 3.1 Lite first (cheapest, about $0.05 a second at 720p), then Omni. A model that no longer exists
 * is skipped straight away. Making a video takes a minute or more, so it works in three steps:
 *   start(prompt) → a job id   ·   status(job) → running | done | failed   ·   part(job, i) → piece i of the video
 * The finished video can be bigger than one serverless response allows, so the browser downloads it in pieces.
 * Needs a billing-enabled Gemini key (the free tier can't make videos). The key never leaves the server.
 */
import { geminiEnabled, maskKey, splitKeys } from './providers.js'

const API = 'https://generativelanguage.googleapis.com/v1beta'
const DEFAULT_MODELS = ['veo-3.1-lite-generate-preview', 'gemini-omni-1.2-flash', 'gemini-omni-1.1-flash', 'veo-3.1-fast-generate-preview']
/** bytes per piece: ~2.2 MB, well under Vercel's 4.5 MB response limit (multiple of 3, so base64 pieces line up) */
const CHUNK_BYTES = Math.max(3, Math.floor(((Number(process.env.VIDEO_CHUNK_CHARS) || 3_000_000) * 3) / 4 / 3) * 3)
const MAX_PROMPT = 1500

const keys = () => splitKeys(process.env.GEMINI_API_KEYS)
const models = () => {
  const v = splitKeys(process.env.GEMINI_VIDEO_MODELS)
  return v.length ? v : DEFAULT_MODELS
}
const isVeo = (model: string) => /^veo/i.test(model)
const seconds = () => Math.min(10, Math.max(3, Math.round(Number(process.env.VIDEO_SECONDS) || 6)))
/** Veo takes 4, 6 or 8 seconds */
const veoSeconds = () => [4, 6, 8].reduce((best, s) => (Math.abs(s - seconds()) < Math.abs(best - seconds()) ? s : best), 6)
const resolution = () => (['360p', '720p', '1080p'].includes(String(process.env.VIDEO_RESOLUTION)) ? String(process.env.VIDEO_RESOLUTION) : '720p')

type R = { status: number; body: Record<string, unknown> }
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { ok: false, error, ...extra } })

/**
 * A job id the browser can hold: kind (o = Omni interaction, v = Veo operation) + which key started it (its
 * position in GEMINI_API_KEYS) + Google's id. Older ids without a kind are Omni.
 */
type Job = { kind: 'o' | 'v'; key: string; id: string }
const encodeJob = (kind: 'o' | 'v', keyIndex: number, id: string) => `${kind}${keyIndex}.${id}`
function decodeJob(job: unknown): Job | null {
  if (typeof job !== 'string') return null
  const m = /^([ov]?)(\d{1,2})\.([A-Za-z0-9_\-/.]{4,300})$/.exec(job)
  if (!m || m[3].includes('..')) return null
  const key = keys()[Number(m[2])]
  if (!key) return null
  const kind = m[1] === 'v' ? 'v' : 'o'
  return { kind, key, id: kind === 'o' ? m[3].replace(/^interactions\//, '') : m[3] }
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

// ---------------------------------------------------------------- start

function startRequest(model: string, prompt: string) {
  if (isVeo(model))
    return {
      url: `${API}/models/${encodeURIComponent(model)}:predictLongRunning`,
      body: { instances: [{ prompt }], parameters: { aspectRatio: '16:9', resolution: resolution() === '360p' ? '720p' : resolution(), durationSeconds: veoSeconds() } },
    }
  return {
    url: `${API}/interactions`,
    body: {
      model,
      input: [{ type: 'text', text: prompt }],
      response_format: { type: 'video', aspect_ratio: '16:9', resolution: resolution(), duration: `${seconds()}s` },
      generation_config: { video_config: { task: 'text_to_video' } },
      background: true,
      store: true,
    },
  }
}

export async function startVideo(body: unknown): Promise<R> {
  const prompt = typeof (body as { prompt?: unknown })?.prompt === 'string' ? (body as { prompt: string }).prompt.trim().slice(0, MAX_PROMPT) : ''
  if (!prompt) return fail(400, 'Missing "prompt".')
  if (!geminiEnabled()) return fail(503, 'Videos are switched off on this website.')
  const list = keys()
  if (!list.length) return fail(503, 'No Gemini API key configured.')
  const attempts: string[] = []
  for (const model of models()) {
    const req = startRequest(model, prompt)
    for (let k = 0; k < list.length; k++) {
      const { res, text, json } = await google(req.url, list[k], { method: 'POST', body: JSON.stringify(req.body) }).catch((e) => ({ res: null, text: (e as Error).message, json: null }))
      const id = isVeo(model) ? json?.name : (json?.id ?? json?.name)
      if (res?.ok && typeof id === 'string') {
        console.log(`[video] started ${model} key ${maskKey(list[k])} → ${id}`)
        return { status: 200, body: { ok: true, job: encodeJob(isVeo(model) ? 'v' : 'o', k, id), model } }
      }
      const err = `${model} key ${maskKey(list[k])}: HTTP ${res?.status ?? 0} ${text.slice(0, 200)}`
      attempts.push(err)
      console.warn(`[video] ✗ ${err}`)
      // the prompt was refused: no other key or model will help
      if (/safety|blocked|prohibited|policy/i.test(text)) return fail(422, 'That video was blocked by the safety filter. Try describing it differently.', { attempts })
      // model doesn't exist (any more) or the request shape is wrong for it → next model; anything else → next key
      if (res?.status === 404 || res?.status === 400 || /not found|is not supported|deprecated|shut ?down/i.test(text)) break
    }
  }
  const paidHint = attempts.some((a) => /billing|paid|free.?tier|limit:\s*0|PERMISSION_DENIED/i.test(a))
  return fail(502, paidHint ? 'Videos need a Gemini key with billing turned on.' : 'Could not start the video right now. Please try again in a minute.', { attempts })
}

// ---------------------------------------------------------------- status + download

type Found = { state: 'running' } | { state: 'failed'; error: string } | { state: 'done'; mimeType: string; data?: string; uri?: string }

const blockedMsg = (reason: string) =>
  /safety|blocked|policy|filter|rai/i.test(reason) ? 'That video was blocked by the safety filter.' : `The video could not be made (${reason.slice(0, 120)}).`

/** Omni: the video is inline in the model_output step (or a link). */
function omniVideo(json: any): Found {
  const st = String(json.status ?? json.state ?? '').toLowerCase()
  if (json.error?.message || /^(failed|cancel+ed|expired|incomplete|error)$/.test(st)) return { state: 'failed', error: blockedMsg(String(json.errors?.[0]?.message ?? json.error?.message ?? st)) }
  const pools: any[] = [...(json?.steps ?? []).flatMap((s: any) => s?.content ?? []), ...(json?.outputs ?? []), ...(json?.output ?? [])]
  for (const c of pools) {
    const v = c?.type === 'video' ? c : (c?.video ?? null)
    const data = v?.data ?? v?.inline_data?.data ?? v?.inlineData?.data
    const uri = v?.uri ?? v?.file_uri ?? v?.fileUri ?? v?.url
    if (data || uri) return { state: 'done', mimeType: v.mime_type ?? v.mimeType ?? 'video/mp4', data, uri }
  }
  if (/^(completed|succeeded|done)$/.test(st)) return { state: 'failed', error: 'The video finished but came back empty. Try again.' }
  return { state: 'running' }
}

/** Veo: a long-running operation; when done the response holds a file link (or a safety-filter reason). */
function veoVideo(json: any): Found {
  if (json.error?.message) return { state: 'failed', error: blockedMsg(String(json.error.message)) }
  if (!json.done) return { state: 'running' }
  const r = json.response?.generateVideoResponse ?? json.response ?? {}
  const sample = (r.generatedSamples ?? r.generatedVideos ?? r.videos ?? [])[0]
  const v = sample?.video ?? sample
  const uri = v?.uri ?? v?.gcsUri
  const data = v?.bytesBase64Encoded ?? v?.videoBytes
  if (uri || data) return { state: 'done', mimeType: v?.mimeType ?? 'video/mp4', uri, data }
  const filtered = r.raiMediaFilteredReasons?.[0] ?? (r.raiMediaFilteredCount ? 'safety filter' : '')
  return { state: 'failed', error: filtered ? blockedMsg(String(filtered)) : 'The video finished but came back empty. Try again.' }
}

async function lookup(job: Job): Promise<Found | { state: 'gone' } | { state: 'error'; error: string }> {
  const url = job.kind === 'v' ? `${API}/${job.id.split('/').map(encodeURIComponent).join('/')}` : `${API}/interactions/${encodeURIComponent(job.id)}`
  const { res, text, json } = await google(url, job.key, {}, 50_000).catch((e) => ({ res: null, text: (e as Error).message, json: null }))
  if (res?.status === 404) return { state: 'gone' }
  if (!res?.ok || !json) return { state: 'error', error: `Could not check the video (${res?.status ?? 'network'}): ${text.slice(0, 160)}` }
  return job.kind === 'v' ? veoVideo(json) : omniVideo(json)
}

/** The whole finished video as bytes (inline data, or downloaded from the file link with the key). */
async function videoBytes(job: Job, found: Extract<Found, { state: 'done' }>): Promise<Buffer> {
  if (found.data) return Buffer.from(found.data, 'base64')
  const dl = await fetch(found.uri!, { headers: { 'x-goog-api-key': job.key }, redirect: 'follow' })
  if (!dl.ok) throw new Error(`Download failed (${dl.status}).`)
  return Buffer.from(await dl.arrayBuffer())
}

/** running | done (with how many pieces to download) | failed */
export async function videoStatus(jobParam: unknown): Promise<R> {
  const job = decodeJob(jobParam)
  if (!job) return fail(400, 'Unknown video job.')
  const f = await lookup(job)
  if (f.state === 'gone') return { status: 200, body: { ok: true, state: 'failed', error: 'This video expired. Ask for it again.' } }
  if (f.state === 'error') return fail(502, f.error)
  if (f.state === 'running') return { status: 200, body: { ok: true, state: 'running' } }
  if (f.state === 'failed') return { status: 200, body: { ok: true, state: 'failed', error: f.error } }
  // inline data: its size is known; a file link must be downloaded once to count the pieces
  const size = f.data ? Math.floor((f.data.replace(/=+$/, '').length * 3) / 4) : (await videoBytes(job, f).catch(() => null))?.length
  if (!size) return fail(502, 'Could not download the finished video. Try again.')
  return { status: 200, body: { ok: true, state: 'done', mimeType: f.mimeType, parts: Math.max(1, Math.ceil(size / CHUNK_BYTES)) } }
}

/** One piece of the finished video, as raw bytes. */
export async function videoPart(jobParam: unknown, partParam: unknown): Promise<{ status: number; bytes?: Buffer; mimeType?: string; body?: Record<string, unknown> }> {
  const job = decodeJob(jobParam)
  const part = Number(partParam)
  if (!job || !Number.isInteger(part) || part < 0) return fail(400, 'Bad request.')
  const f = await lookup(job)
  if (f.state !== 'done') return fail(404, 'Video not ready.')
  if (f.data) {
    // decode only this piece: CHUNK_BYTES is a multiple of 3, so the base64 slice is exactly 4/3 of it
    const per = (CHUNK_BYTES / 3) * 4
    const slice = f.data.slice(part * per, (part + 1) * per)
    if (!slice) return fail(404, 'No such part.')
    return { status: 200, bytes: Buffer.from(slice, 'base64'), mimeType: f.mimeType }
  }
  const all = await videoBytes(job, f).catch(() => null)
  if (!all) return fail(502, 'Download failed.')
  const piece = all.subarray(part * CHUNK_BYTES, (part + 1) * CHUNK_BYTES)
  if (!piece.length) return fail(404, 'No such part.')
  return { status: 200, bytes: piece, mimeType: f.mimeType }
}

/**
 * Short teacher videos (Gemini Omni via /api/video). Making one takes a minute or two, so the job id is saved on
 * the device straight away: closing the chat or reloading the page doesn't lose it, it just carries on.
 */
import { db } from './db'
import { hash } from './utils'

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')
const STYLE =
  'Style: clean, colourful educational animation for school students; simple shapes, smooth slow camera, accurate science, no talking people, no on-screen text except a few short English labels.'
const POLL_MS = 8000
const MAX_WAIT_MS = 8 * 60_000

export const videoKey = (prompt: string) => `vid:${hash(prompt)}`

export type VideoProgress = { state: 'starting' | 'making' | 'downloading'; startedAt: number }

const inflight = new Map<string, Promise<string>>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${API_BASE}/api/video${path}`, init)
  const json = await res.json().catch(() => ({ ok: false, error: `The video service answered ${res.status}.` }))
  if (!json.ok) throw new Error(json.error || 'The video service failed.')
  return json
}

/** Returns a playable URL for the video, making it first if needed. `fresh` makes a new one instead of the saved one. */
export function getVideo(prompt: string, fresh = false, onProgress?: (p: VideoProgress) => void): Promise<string> {
  const key = videoKey(prompt)
  const running = inflight.get(key)
  if (running && !fresh) return running
  const p = (async () => {
    let row = await db.videos.get(key)
    if (!fresh && row?.status === 'done' && row.blob) return URL.createObjectURL(row.blob)
    if (!fresh && row?.status === 'failed') throw new Error(row.error || 'The video could not be made.')
    const startedAt = row?.status === 'making' && !fresh ? row.createdAt : Date.now()
    if (fresh || row?.status !== 'making' || !row.job) {
      onProgress?.({ state: 'starting', startedAt })
      const { job } = await api('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: `${prompt}\n${STYLE}` }) })
      row = { key, prompt, job, status: 'making', createdAt: startedAt }
      await db.videos.put(row)
    }
    const job = row.job!
    for (;;) {
      onProgress?.({ state: 'making', startedAt })
      if (Date.now() - startedAt > MAX_WAIT_MS) {
        await db.videos.put({ ...row, status: 'failed', error: 'The video took too long. Try again.' })
        throw new Error('The video took too long. Try again.')
      }
      let s: { state: string; parts?: number; mimeType?: string; error?: string }
      try {
        s = await api(`?job=${encodeURIComponent(job)}`)
      } catch {
        await sleep(POLL_MS) // a network hiccup while waiting: just check again
        continue
      }
      if (s.state === 'failed') {
        await db.videos.put({ ...row, status: 'failed', error: s.error })
        throw new Error(s.error || 'The video could not be made.')
      }
      if (s.state === 'done') {
        onProgress?.({ state: 'downloading', startedAt })
        const pieces: ArrayBuffer[] = []
        for (let i = 0; i < (s.parts ?? 1); i++) {
          const res = await fetch(`${API_BASE}/api/video?job=${encodeURIComponent(job)}&part=${i}`)
          if (!res.ok) throw new Error('Could not download the video. Try again.')
          pieces.push(await res.arrayBuffer())
        }
        const blob = new Blob(pieces, { type: s.mimeType || 'video/mp4' })
        await db.videos.put({ key, prompt, job, blob, status: 'done', createdAt: startedAt }).catch(() => {})
        return URL.createObjectURL(blob)
      }
      await sleep(POLL_MS)
    }
  })()
  inflight.set(key, p)
  p.finally(() => inflight.get(key) === p && inflight.delete(key)).catch(() => {})
  return p
}

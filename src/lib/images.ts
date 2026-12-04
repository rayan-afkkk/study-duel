/**
 * Illustrations for "Picture it" storyboards.
 * 1) /api/image (server: Cloudflare Workers AI, then Gemini image models)  2) fallback: Pollinations, a free keyless image API.
 * Every picture is saved in IndexedDB, so a refresh never regenerates it.
 */
import type { ImageResponse } from '@shared/schemas'
import { db } from './db'
import { hash } from './utils'

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')

export const imageKey = (docId: string, prompt: string) => `img:${docId}:${hash(prompt)}`

/** After the server says it has no image model, skip straight to the fallback for a while. */
let serverDownUntil = 0

/** Why the server couldn't draw (shown in the UI so problems like missing keys are visible). */
let serverProblem: string | undefined
const listeners = new Set<() => void>()
export const getServerProblem = () => serverProblem
export function onServerProblem(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function setServerProblem(p: string | undefined) {
  serverProblem = p
  listeners.forEach((f) => f())
}

/**
 * The free service allows ONE anonymous picture every ~45 s per network; asking faster returns a
 * "Free limit reached" placeholder image. So requests are spaced out (across tabs too) and queued.
 */
const FREE_GAP_MS = 47_000
const FREE_KEY = 'studyduel:freeImageAt'
let freeChain: Promise<void> = Promise.resolve()
const lastFree = () => {
  try {
    return Number(localStorage.getItem(FREE_KEY) ?? 0)
  } catch {
    return 0
  }
}
function waitFreeTurn(onWait?: (until: number) => void) {
  const turn = freeChain.then(async () => {
    const until = lastFree() + FREE_GAP_MS
    if (until > Date.now()) {
      onWait?.(until)
      await new Promise((r) => setTimeout(r, until - Date.now()))
    }
    try {
      localStorage.setItem(FREE_KEY, String(Date.now()))
    } catch {
      /* storage blocked: spacing still works inside this tab via the chain */
    }
  })
  freeChain = turn.then(
    () => new Promise((r) => setTimeout(r, 0)),
    () => {},
  )
  return turn
}

async function fromServer(prompt: string): Promise<{ blob: Blob; model: string }> {
  // the server stops itself after ~90 s; this only guards against a connection that hangs
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 120_000)
  let json: ImageResponse
  try {
    const res = await fetch(`${API_BASE}/api/image`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: ctrl.signal,
    })
    try {
      json = await res.json()
    } catch {
      throw new Error(`image server returned ${res.status}`)
    }
  } catch (e) {
    throw ctrl.signal.aborted ? new Error('image server timed out') : e
  } finally {
    clearTimeout(timer)
  }
  if (!json.ok) throw new Error(json.error)
  const bytes = Uint8Array.from(atob(json.data), (c) => c.charCodeAt(0))
  return { blob: new Blob([bytes], { type: json.mimeType }), model: json.model }
}

const pollinationsUrl = (prompt: string, seed: number) =>
  `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=768&nologo=true&seed=${seed}&model=flux`

/** Loads the picture so we know it really exists (an <img> works even where fetch() is blocked by CORS). */
const probe = (url: string, ms = 90_000) =>
  new Promise<void>((resolve, reject) => {
    const img = new Image()
    const t = setTimeout(() => reject(new Error('The free image service took too long.')), ms)
    img.onload = () => {
      clearTimeout(t)
      resolve()
    }
    img.onerror = () => {
      clearTimeout(t)
      reject(new Error('The free image service is busy. Try again in a minute.'))
    }
    img.src = url
  })

async function fromPollinations(prompt: string, seed: number): Promise<{ blob?: Blob; url?: string }> {
  const url = pollinationsUrl(prompt, seed)
  try {
    const res = await fetch(url)
    if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) return { blob: await res.blob() }
  } catch {
    /* CORS or network: fall through to <img> loading */
  }
  await probe(url)
  return { url }
}

const inflight = new Map<string, Promise<string>>()

/**
 * Returns an object URL / URL for the picture, generating and saving it if needed.
 * `variant` > 0 draws a fresh take and replaces the saved picture.
 */
export function getImage(docId: string, prompt: string, variant = 0, onWait?: (until: number) => void): Promise<string> {
  const key = imageKey(docId, prompt)
  const running = inflight.get(key)
  if (running) return running
  const p = (async () => {
    if (variant === 0) {
      const saved = await db.images.get(key)
      if (saved?.blob) return URL.createObjectURL(saved.blob)
      if (saved?.url) return saved.url
    }

    const seed = parseInt(hash(prompt + '|' + variant).slice(-6), 36) % 1_000_000
    // a different variant asks for a fresh take on the same scene
    const full = variant ? `${prompt} (alternative take #${variant + 1})` : prompt
    let row: { blob?: Blob; url?: string; source: string } | null = null
    if (Date.now() > serverDownUntil) {
      try {
        const r = await fromServer(full)
        row = { blob: r.blob, source: r.model }
        setServerProblem(undefined)
      } catch (e) {
        const msg = (e as Error).message
        console.warn('[images] server image failed, using free fallback:', msg)
        setServerProblem(msg)
        if (/no image model|no image api keys/i.test(msg)) serverDownUntil = Date.now() + 3 * 60_000
      }
    }
    if (!row) {
      await waitFreeTurn(onWait)
      row = { ...(await fromPollinations(full, seed)), source: 'pollinations' }
    }
    // saving can fail when the browser's storage is full: still show the picture
    await db.images.put({ key, docId, ...row, createdAt: Date.now() }).catch((e) => console.warn('[images] could not save picture:', e))
    return row.blob ? URL.createObjectURL(row.blob) : row.url!
  })()
  inflight.set(key, p)
  p.finally(() => inflight.delete(key)).catch(() => {})
  return p
}

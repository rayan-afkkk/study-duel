/**
 * Natural ElevenLabs voices through /api/tts (the key stays on the server). Everything here fails soft: if the
 * server has no key, the quota is used up or the network drops, callers fall back to the browser's own voice.
 */
export type VoiceGender = 'f' | 'm'
/** How a teacher sounds: their ElevenLabs voice, plus pitch/speed for the device voice when that is used. */
export interface VoiceSpec {
  gender: VoiceGender
  voiceId?: string
  pitch?: number
  rate?: number
}

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')
const MAX_CHARS = 1200
/** 0.1 s of silence: played inside the tap so phones allow the real audio that follows. */
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA'

let state: 'unknown' | 'on' | 'off' = 'unknown'
let checking: Promise<boolean> | null = null

/** Is ElevenLabs set up on the server? Asked once per visit. */
export function cloudVoiceReady(): Promise<boolean> {
  if (state !== 'unknown') return Promise.resolve(state === 'on')
  if (typeof window === 'undefined') return Promise.resolve(false)
  checking ??= fetch(`${API_BASE}/api/tts`)
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((j: { enabled?: boolean }) => {
      state = j.enabled ? 'on' : 'off'
      return state === 'on'
    })
    .catch(() => {
      state = 'off'
      return false
    })
  return checking
}
export const cloudVoiceOn = () => state === 'on'

/** Only English-script text: ElevenLabs' fast model doesn't read Urdu script well, so Urdu keeps the device voice. */
export const cloudVoiceFits = (text: string, lang?: string) => !/[؀-ۿ]/.test(text) && (!lang || /^en/i.test(lang))

const cache = new Map<string, Promise<string | null>>()
let failures = 0

/** Fetch (and remember) the audio for one sentence. Resolves to a blob URL, or null when the cloud voice can't help. */
export function fetchSpeech(text: string, voice: VoiceGender = 'f', voiceId?: string): Promise<string | null> {
  const clean = text.trim().slice(0, MAX_CHARS)
  if (!clean || state === 'off') return Promise.resolve(null)
  const key = `${voiceId ?? voice}|${clean}`
  const hit = cache.get(key)
  if (hit) return hit
  const p = fetch(`${API_BASE}/api/tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: clean, voice, voiceId }),
  })
    .then(async (r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('audio')) throw new Error(`tts ${r.status}`)
      failures = 0
      return URL.createObjectURL(await r.blob())
    })
    .catch(() => {
      cache.delete(key)
      // quota used up / key broken: stop asking for the rest of this visit after a few misses
      if (++failures >= 3) state = 'off'
      return null
    })
  cache.set(key, p)
  // keep memory small: forget the oldest clips
  if (cache.size > 80) {
    const [oldest] = cache.keys()
    cache.get(oldest)?.then((u) => u && URL.revokeObjectURL(u))
    cache.delete(oldest)
  }
  return p
}

let audio: HTMLAudioElement | null = null
const player = () => (audio ??= new Audio())
let stopCurrent: (() => void) | null = null

/** Call synchronously inside a click/tap so later (async) playback is allowed on phones. */
export function unlockCloudAudio() {
  if (state === 'off' || typeof window === 'undefined') return
  const a = player()
  if (!a.paused) return
  a.src = SILENCE
  a.play().catch(() => {})
}

/**
 * Play one clip. Resolves 'ended' when it finishes, 'stopped' when cut off by stopCloudAudio(), or 'error' when
 * the browser refused to play it (the caller then uses the device voice). `onTick` fires while sound is playing
 * (used to move the teacher's mouth).
 */
export function playClip(url: string, rate = 1, onTick?: () => void): Promise<'ended' | 'stopped' | 'error'> {
  stopCloudAudio()
  const a = player()
  return new Promise((resolve) => {
    let done = false
    let tick: ReturnType<typeof setInterval> | undefined
    const finish = (r: 'ended' | 'stopped' | 'error') => {
      if (done) return
      done = true
      clearInterval(tick)
      a.onended = a.onerror = null
      if (stopCurrent === stop) stopCurrent = null
      resolve(r)
    }
    const stop = () => {
      a.pause()
      finish('stopped')
    }
    stopCurrent = stop
    a.onended = () => finish('ended')
    a.onerror = () => finish('error')
    a.src = url
    a.playbackRate = rate
    a.play().then(
      () => {
        if (onTick) tick = setInterval(onTick, 140)
      },
      () => finish('error'),
    )
  })
}

export function stopCloudAudio() {
  stopCurrent?.()
}

// find out early (while the page loads) whether natural voices are on, so the first tap doesn't wait for it
if (typeof window !== 'undefined') setTimeout(() => void cloudVoiceReady(), 1500)

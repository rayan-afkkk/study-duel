/**
 * Text-to-speech through ElevenLabs. The key stays on the server (ELEVENLABS_API_KEY); the browser only gets audio.
 * When no key is set, or ElevenLabs fails (quota used up, bad key), the app falls back to the browser's own voice.
 */
const API = 'https://api.elevenlabs.io/v1/text-to-speech'
/** ElevenLabs default voices: Sarah (female) and George (male). Override with ELEVENLABS_VOICE_F / ELEVENLABS_VOICE_M. */
const DEFAULT_VOICES = { f: 'EXAVITQu4vr4xnSDxMaL', m: 'JBFqnCBsd6RMkjVDRZzb' }
export const MAX_TTS_CHARS = 1200

const keys = () =>
  (process.env.ELEVENLABS_API_KEY ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)

export function ttsStatus() {
  return { status: 200, body: { enabled: keys().length > 0 } }
}

type Result = { status: number; audio?: ArrayBuffer; body?: { ok: false; error: string } }

export async function runTts(body: unknown): Promise<Result> {
  const b = (body ?? {}) as { text?: unknown; voice?: unknown; voiceId?: unknown }
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, MAX_TTS_CHARS) : ''
  if (!text) return { status: 400, body: { ok: false, error: 'No text' } }
  const list = keys()
  if (!list.length) return { status: 503, body: { ok: false, error: 'ElevenLabs is not configured' } }
  const gender = b.voice === 'm' ? 'm' : 'f'
  const fallbackVoice = (gender === 'm' ? process.env.ELEVENLABS_VOICE_M : process.env.ELEVENLABS_VOICE_F)?.trim() || DEFAULT_VOICES[gender]
  // a teacher's own voice (ElevenLabs voice IDs are 20 letters/digits); the plain female/male voice is the backup
  const wanted = typeof b.voiceId === 'string' && /^[A-Za-z0-9]{20}$/.test(b.voiceId) ? b.voiceId : fallbackVoice
  const model = process.env.ELEVENLABS_MODEL?.trim() || 'eleven_flash_v2_5'

  let last = 'ElevenLabs failed'
  let voiceId = wanted
  for (let k = 0; k < list.length; k++) {
    const key = list[k]
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 20_000)
    try {
      const res = await fetch(`${API}/${voiceId}?output_format=mp3_44100_64`, {
        method: 'POST',
        headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
        signal: ctrl.signal,
      })
      if (res.ok) return { status: 200, audio: await res.arrayBuffer() }
      const detail = await res.text().catch(() => '')
      last = `ElevenLabs ${res.status}: ${detail.slice(0, 160)}`
      console.warn(`[tts] ✗ key …${key.slice(-4)} → ${last}`)
      // that voice isn't available on this account: same key, the plain voice
      if ((res.status === 400 || res.status === 404 || res.status === 422) && voiceId !== fallbackVoice && /voice/i.test(detail)) {
        voiceId = fallbackVoice
        k--
        continue
      }
      // a bad key or used-up quota: try the next key; anything else (bad text) won't change
      if (![401, 402, 403, 429].includes(res.status)) break
    } catch (e) {
      last = (e as Error).name === 'AbortError' ? 'ElevenLabs timed out' : (e as Error).message
    } finally {
      clearTimeout(timer)
    }
  }
  return { status: 502, body: { ok: false, error: last } }
}

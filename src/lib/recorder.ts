/**
 * Records the microphone as a small 16 kHz mono WAV (works in every modern browser, iPhone included), so a voice
 * message can be transcribed by the AI instead of relying on the browser's own speech recognition.
 */
const RATE = 16_000
/** ~2.5 MB of base64 per minute; Vercel accepts request bodies up to 4.5 MB. */
export const MAX_SECONDS = 80

export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window !== 'undefined' && !!(window.AudioContext || (window as any).webkitAudioContext)

export interface Recording {
  /** stop and get the WAV as base64 (no data: prefix) */
  stop: () => Promise<{ mimeType: string; data: string; seconds: number }>
  cancel: () => void
  /** 0..1 loudness, for a level meter */
  level: () => number
}

export async function startRecording(onAutoStop?: () => void): Promise<Recording> {
  const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext
  // create + resume inside the tap (iPhone requires it), before awaiting the mic
  const ctx = new Ctx()
  void ctx.resume()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
  } catch (e) {
    void ctx.close()
    throw e
  }
  const src = ctx.createMediaStreamSource(stream)
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  let total = 0
  let lvl = 0
  let closed = false
  const maxSamples = ctx.sampleRate * MAX_SECONDS
  proc.onaudioprocess = (e) => {
    if (closed) return
    const data = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(data)
    total += data.length
    let sum = 0
    for (let i = 0; i < data.length; i += 16) sum += data[i] * data[i]
    lvl = Math.min(1, Math.sqrt(sum / (data.length / 16)) * 4)
    if (total >= maxSamples) onAutoStop?.()
  }
  src.connect(proc)
  proc.connect(ctx.destination)

  const close = () => {
    if (closed) return
    closed = true
    proc.disconnect()
    src.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  }

  return {
    level: () => lvl,
    cancel: close,
    stop: async () => {
      const inRate = ctx.sampleRate
      close()
      const pcm = downsample(chunks, total, inRate, RATE)
      return { mimeType: 'audio/wav', data: toBase64(encodeWav(pcm, RATE)), seconds: pcm.length / RATE }
    },
  }
}

function downsample(chunks: Float32Array[], total: number, inRate: number, outRate: number) {
  const all = new Float32Array(total)
  let o = 0
  for (const c of chunks) {
    all.set(c, o)
    o += c.length
  }
  if (inRate === outRate) return all
  const ratio = inRate / outRate
  const out = new Float32Array(Math.floor(total / ratio))
  for (let i = 0; i < out.length; i++) {
    // average the samples that fall into this output slot (cheap low-pass)
    const start = Math.floor(i * ratio)
    const end = Math.min(total, Math.floor((i + 1) * ratio))
    let s = 0
    for (let j = start; j < end; j++) s += all[j]
    out[i] = s / Math.max(1, end - start)
  }
  return out
}

function encodeWav(pcm: Float32Array, rate: number) {
  const buf = new ArrayBuffer(44 + pcm.length * 2)
  const v = new DataView(buf)
  const str = (off: number, s: string) => [...s].forEach((c, i) => v.setUint8(off + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]))
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true)
  }
  return new Uint8Array(buf)
}

function toBase64(bytes: Uint8Array) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

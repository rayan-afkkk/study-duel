/**
 * Web Speech API helpers: sentence-by-sentence TTS (with highlight + mouth events) and STT.
 */
import type { Language } from '@shared/schemas'
import { mathToSpeech, protectMath } from './math'
import { cloudVoiceFits, cloudVoiceOn, cloudVoiceReady, fetchSpeech, playClip, stopCloudAudio, unlockCloudAudio, type VoiceSpec } from './cloudVoice'

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

/**
 * Call synchronously inside a tap. Phones (iPhone especially) only let audio and the device voice start from a
 * tap; once started like this, the later (after-network) playback is allowed too.
 */
export function primeSpeech() {
  unlockCloudAudio()
  if (!ttsSupported() || speechSynthesis.speaking || speechSynthesis.pending) return
  const u = new SpeechSynthesisUtterance(' ')
  u.volume = 0
  speechSynthesis.speak(u)
}
export const sttSupported = () =>
  typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)

const LANG_CODES: Record<Language, string[]> = {
  en: ['en-GB', 'en-US', 'en-IN', 'en'],
  ur: ['ur-PK', 'ur-IN', 'ur', 'hi-IN'],
  roman: ['en-IN', 'hi-IN', 'en-GB', 'en'],
}

let voicesCache: SpeechSynthesisVoice[] = []
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!ttsSupported()) return Promise.resolve([])
  const v = speechSynthesis.getVoices()
  if (v.length) return Promise.resolve((voicesCache = v))
  return new Promise((resolve) => {
    const done = () => resolve((voicesCache = speechSynthesis.getVoices()))
    speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1200)
  })
}

/** Rough quality score: neural/online voices sound far more human than the old offline ones. */
function voiceQuality(v: SpeechSynthesisVoice) {
  const n = v.name
  let q = 0
  if (/natural|neural/i.test(n)) q += 60
  if (/online/i.test(n)) q += 25
  if (/premium|enhanced/i.test(n)) q += 35
  if (/google/i.test(n)) q += 20
  if (/samantha|daniel|karen|moira|serena|arthur|aria|jenny|guy|sonia|ryan|libby|neerja|prabhat|asad|uzma|salman|gul|swara|madhur/i.test(n)) q += 15
  if (/espeak|compact|robot|zarvox|albert|bad news|bells|bubbles|cellos|whisper|trinoids|jester|organ|superstar|wobble/i.test(n)) q -= 80
  return q
}

const FEMALE = /female|woman|samantha|karen|moira|serena|aria|jenny|sonia|libby|neerja|uzma|gul|swara|zira|susan|hazel|heera|kalpana|tessa|fiona|victoria|allison|ava|emma|olivia|natasha|clara|salma/i
const MALE = /\bmale\b|\bman\b|daniel|arthur|guy|ryan|prabhat|asad|salman|madhur|david|mark|george|ravi|hemant|alex|fred|thomas|oliver|william|james|brian|christopher|eric|roger|steffan/i
export const voiceGender = (v?: SpeechSynthesisVoice) => (!v ? undefined : FEMALE.test(v.name) ? 'f' : MALE.test(v.name) ? 'm' : undefined)

/** Voices for a language, most natural-sounding first. */
export function rankedVoices(lang: Language): SpeechSynthesisVoice[] {
  const voices = voicesCache.length ? voicesCache : ttsSupported() ? speechSynthesis.getVoices() : []
  const codes = LANG_CODES[lang]
  const scored: { v: SpeechSynthesisVoice; score: number }[] = []
  for (const v of voices) {
    const idx = codes.findIndex((c) => v.lang.toLowerCase().replace('_', '-').startsWith(c.toLowerCase()))
    if (idx < 0) continue
    scored.push({ v, score: voiceQuality(v) + (codes.length - idx) * 6 })
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.v)
}

/** The best device voice for a language, matching a teacher's gender when the device has one. */
export function pickVoiceFor(lang: Language, gender?: 'f' | 'm') {
  const ranked = rankedVoices(lang)
  return (gender && ranked.find((v) => voiceGender(v) === gender)) || ranked[0]
}

/** Pick up to `count` distinct voices for a language (for two podcast hosts). */
export function pickVoices(lang: Language, count = 1): SpeechSynthesisVoice[] {
  return rankedVoices(lang).slice(0, count)
}

/** A female and a male voice for the two podcast hosts (falls back to the best voices available). */
export function pickHostVoices(lang: Language): [SpeechSynthesisVoice | undefined, SpeechSynthesisVoice | undefined] {
  const ranked = rankedVoices(lang)
  const f = ranked.find((v) => voiceGender(v) === 'f')
  const m = ranked.find((v) => voiceGender(v) === 'm')
  const a = f ?? ranked[0]
  const b = m && m !== a ? m : ranked.find((v) => v !== a) ?? a
  return [a, b]
}

export const langCode = (lang: Language) => LANG_CODES[lang][0]

export function splitSentences(text: string): string[] {
  // keep formulas whole: the "." in $2.5\,m/s^2$ must not end a sentence
  const { text: safe, restore } = protectMath(text.replace(/\s+/g, ' ').trim())
  const clean = safe.replace(/\*\*/g, '')
  if (!clean) return []
  const parts = clean.match(/[^.!?۔؟]+[.!?۔؟]*["')\]]*\s*/g) ?? [clean]
  return parts.map((s) => restore(s.trim())).filter(Boolean)
}

/**
 * Rewrite text the way a person would read it aloud: no markdown symbols, abbreviations and
 * science symbols spoken as words, brackets read as a short aside.
 */
export function humanize(text: string, lang?: string): string {
  let t = mathToSpeech(text)
    .replace(/\*\*|__|`|#+\s|^\s*[-•*]\s+/gm, '')
    .replace(/\s*\(([^)]{1,80})\)/g, ', $1,')
    .replace(/\s*(?:→|->|⟶|=>)\s*/g, ', which gives ')
    .replace(/\s*…|\.\.\./g, '... ')
  if (!lang || lang.startsWith('en')) {
    t = t
      .replace(/\be\.g\.,?/gi, 'for example,')
      .replace(/\bi\.e\.,?/gi, 'that is,')
      .replace(/\betc\./gi, 'et cetera.')
      .replace(/\bvs\.?\s/gi, 'versus ')
      .replace(/\bapprox\.\s/gi, 'approximately ')
      .replace(/\bFig\.\s/g, 'Figure ')
      .replace(/\bEq\.\s/g, 'Equation ')
      .replace(/\bNo\.\s(?=\d)/g, 'number ')
      .replace(/\bm\/s(²|\^2)/g, 'metres per second squared')
      .replace(/\bm\/s\b/g, 'metres per second')
      .replace(/\bkm\/h\b/g, 'kilometres per hour')
      .replace(/\s*°\s?C\b/g, ' degrees Celsius')
      .replace(/\s*°\s?F\b/g, ' degrees Fahrenheit')
      .replace(/\s*°/g, ' degrees')
      .replace(/\s*≈\s*/g, ' is about ')
      .replace(/\s*≠\s*/g, ' is not equal to ')
      .replace(/\s*≤\s*/g, ' is less than or equal to ')
      .replace(/\s*≥\s*/g, ' is greater than or equal to ')
      .replace(/(\S)\s*=\s*(?=\S)/g, '$1 equals ')
      .replace(/(\d)\s*[×x]\s*(?=\d)/g, '$1 times ')
      .replace(/\s*×\s*/g, ' times ')
      .replace(/\s*÷\s*/g, ' divided by ')
      .replace(/\s*±\s*/g, ' plus or minus ')
      .replace(/(²|\^2)/g, ' squared')
      .replace(/(³|\^3)/g, ' cubed')
      .replace(/\band\/or\b/gi, 'and or')
      .replace(/\b([A-Za-z0-9]{1,3})\/([A-Za-z0-9]{1,3})\b/g, '$1 over $2')
      .replace(/\s&\s/g, ' and ')
  }
  return t.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/,\s*([.!?])/g, '$1').replace(/\s+/g, ' ').trim()
}

/** Pause after a phrase, in ms at normal speed, based on how it ends (like a person breathing). */
function pauseFor(chunk: string) {
  if (/(\.\.\.|…)["')\]]*$/.test(chunk)) return 520
  if (/[?؟]["')\]]*$/.test(chunk)) return 460
  if (/[!]["')\]]*$/.test(chunk)) return 420
  if (/[.۔]["')\]]*$/.test(chunk)) return 400
  if (/[;:]$/.test(chunk)) return 300
  if (/[—–-]$/.test(chunk)) return 260
  if (/[,،]$/.test(chunk)) return 190
  return 120
}

/**
 * Split text into natural phrases (sentences, then clauses at , ; : and dashes) with a pause after each.
 * Tiny fragments are merged so the voice doesn't stutter.
 */
export function toPhrases(text: string, splitClauses = true): { text: string; pause: number }[] {
  const sentences = text.match(/[^.!?۔؟]+(?:\.\.\.|[.!?۔؟])*["')\]]*\s*/g) ?? [text]
  const out: { text: string; pause: number }[] = []
  for (const raw of sentences) {
    const sent = raw.trim()
    if (!sent) continue
    const parts = splitClauses ? sent.match(/[^,،;:—–]+(?:[,،;:—–]|$)/g) ?? [sent] : [sent]
    let buf = ''
    for (const p of parts) {
      buf += (buf ? ' ' : '') + p.trim()
      if (buf.split(/\s+/).length >= 4) {
        out.push({ text: buf, pause: pauseFor(buf) })
        buf = ''
      }
    }
    if (buf) {
      if (out.length && buf.split(/\s+/).length < 3 && !/[.!?۔؟]$/.test(out[out.length - 1].text)) {
        const last = out[out.length - 1]
        last.text += ' ' + buf
        last.pause = pauseFor(last.text)
      } else out.push({ text: buf, pause: pauseFor(buf) })
    }
  }
  return out
}

export interface SpeakItem {
  text: string
  voice?: SpeechSynthesisVoice
  pitch?: number
  lang?: string
  /** which ElevenLabs voice to use when the natural cloud voice is on */
  gender?: VoiceSpec['gender']
  voiceId?: string
}

export interface PlayerEvents {
  onIndex?: (i: number) => void
  onBoundary?: () => void
  onState?: (s: 'playing' | 'paused' | 'stopped') => void
}

/**
 * Plays a queue of utterances one by one. Short utterances avoid Chrome's ~15s cut-off bug
 * and let us highlight the sentence being read.
 */
export class SpeechQueue {
  private items: SpeakItem[] = []
  private index = 0
  private state: 'playing' | 'paused' | 'stopped' = 'stopped'
  private token = 0
  rate = 1

  constructor(private events: PlayerEvents = {}) {}

  load(items: SpeakItem[]) {
    this.stop()
    this.items = items
    this.index = 0
  }

  get current() {
    return this.index
  }
  get status() {
    return this.state
  }

  play(from = this.index) {
    if (!this.items.length || (!ttsSupported() && !cloudVoiceOn())) return
    stopCloudAudio()
    if (ttsSupported()) speechSynthesis.cancel()
    primeSpeech()
    this.index = Math.max(0, Math.min(from, this.items.length - 1))
    this.setState('playing')
    this.speakCurrent()
  }

  pause() {
    if (this.state !== 'playing') return
    this.token++
    stopCloudAudio()
    if (ttsSupported()) speechSynthesis.cancel() // cancel + replay current sentence is more reliable than speechSynthesis.pause()
    this.setState('paused')
  }

  resume() {
    if (this.state === 'paused') this.play(this.index)
  }

  stop() {
    this.token++
    stopCloudAudio()
    if (ttsSupported()) speechSynthesis.cancel()
    this.setState('stopped')
  }

  setRate(rate: number) {
    this.rate = rate
    if (this.state === 'playing') this.play(this.index)
  }

  private setState(s: 'playing' | 'paused' | 'stopped') {
    this.state = s
    this.events.onState?.(s)
  }

  private speakCurrent() {
    const item = this.items[this.index]
    if (!item) {
      this.setState('stopped')
      this.events.onIndex?.(-1)
      return
    }
    const token = ++this.token
    const lang = item.voice?.lang ?? item.lang ?? 'en-GB'
    this.events.onIndex?.(this.index)
    if (cloudVoiceFits(item.text, lang)) void this.speakCloud(item, lang, token)
    else this.speakDevice(item, lang, token)
  }

  private next(token: number, wait = 0) {
    setTimeout(() => {
      if (token !== this.token || this.state !== 'playing') return
      this.index++
      this.speakCurrent()
    }, wait)
  }

  /** Natural ElevenLabs voice; the next sentence is fetched while this one plays so there is no gap. */
  private async speakCloud(item: SpeakItem, lang: string, token: number) {
    const live = () => token === this.token && this.state === 'playing'
    if (!(await cloudVoiceReady())) return live() && this.speakDevice(item, lang, token)
    const url = fetchSpeech(humanize(item.text, lang), item.gender, item.voiceId)
    const nxt = this.items[this.index + 1]
    if (nxt && cloudVoiceFits(nxt.text, nxt.voice?.lang ?? nxt.lang ?? lang)) void fetchSpeech(humanize(nxt.text, lang), nxt.gender, nxt.voiceId)
    const clip = await url
    if (!live()) return
    if (!clip) return this.speakDevice(item, lang, token)
    const r = await playClip(clip, this.rate, () => this.events.onBoundary?.())
    if (!live()) return
    if (r === 'error') return this.speakDevice(item, lang, token)
    this.next(token, 280 / this.rate)
  }

  /** The device's own voice (Web Speech API), phrase by phrase with natural pauses. */
  private speakDevice(item: SpeakItem, lang: string, token: number) {
    if (!ttsSupported()) return this.stop()
    // Online voices take a moment to start each utterance, so only split them at sentence ends.
    const local = item.voice ? item.voice.localService : true
    const phrases = toPhrases(humanize(item.text, lang), local)
    // A person reads a touch slower than the engine's default, with slight natural variation.
    const rate = this.rate * 0.93
    const basePitch = item.pitch ?? 1
    const next = () => this.next(token)
    const speakPhrase = (j: number) => {
      if (token !== this.token || this.state !== 'playing') return
      const ph = phrases[j]
      if (!ph) return next()
      const u = new SpeechSynthesisUtterance(ph.text)
      const question = /[?؟]["')\]]*$/.test(ph.text)
      u.rate = Math.max(0.5, rate * (question ? 0.96 : 1) * (0.98 + Math.random() * 0.04))
      u.pitch = Math.min(2, basePitch * (question ? 1.04 : 0.99 + Math.random() * 0.02))
      if (item.voice) u.voice = item.voice
      u.lang = lang
      u.onboundary = () => token === this.token && this.events.onBoundary?.()
      const after = () => {
        if (token !== this.token || this.state !== 'playing') return
        const last = j === phrases.length - 1
        const wait = (last ? Math.max(ph.pause, 380) : ph.pause) / this.rate
        setTimeout(() => speakPhrase(j + 1), wait)
      }
      u.onend = after
      u.onerror = (e) => {
        if (token !== this.token) return
        if (e.error === 'interrupted' || e.error === 'canceled') return
        after()
      }
      speechSynthesis.speak(u)
    }
    speakPhrase(0)
  }
}

let onceToken = 0
/** Stop whatever speakOnce / the cloud voice is saying. */
export function stopSpeaking() {
  onceToken++
  stopCloudAudio()
  if (ttsSupported()) speechSynthesis.cancel()
}

/** Chunks of whole sentences that fit one cloud-voice request. */
function chunkForCloud(text: string, max = 900): string[] {
  const out: string[] = []
  let buf = ''
  for (const s of splitSentences(text)) {
    if (buf && buf.length + s.length + 1 > max) {
      out.push(buf)
      buf = ''
    }
    buf = buf ? `${buf} ${s}` : s.slice(0, max)
  }
  if (buf) out.push(buf)
  return out
}

/**
 * Speak a single string and resolve when finished. Uses the natural ElevenLabs voice when it is set up (call it
 * straight from a tap), otherwise the device voice.
 */
export async function speakOnce(text: string, lang: Language = 'en', rate = 1, voice: VoiceSpec = { gender: 'f' }): Promise<void> {
  const gender = voice.gender
  primeSpeech()
  const token = ++onceToken
  const code = langCode(lang)
  if (cloudVoiceFits(text, code) && (await cloudVoiceReady())) {
    const chunks = chunkForCloud(humanize(text, code))
    const clips = chunks.map((c, i) => (i < 2 ? fetchSpeech(c, gender, voice.voiceId) : null))
    let ok = chunks.length > 0
    for (let i = 0; i < chunks.length && ok; i++) {
      if (i + 1 < chunks.length && !clips[i + 1]) clips[i + 1] = fetchSpeech(chunks[i + 1], gender, voice.voiceId)
      const url = await (clips[i] ?? fetchSpeech(chunks[i], gender, voice.voiceId))
      if (token !== onceToken) return
      if (!url) {
        ok = i > 0 // part already spoken: don't start over in another voice
        if (!ok) break
        return
      }
      const r = await playClip(url, rate)
      if (r === 'stopped' || token !== onceToken) return
      if (r === 'error') {
        if (i > 0) return
        ok = false
      }
    }
    if (ok) return
  }
  if (token !== onceToken) return
  return speakOnceDevice(text, lang, rate, voice)
}

/** Speak with the device voice and resolve when finished (or after a safety timeout — some phones never fire "end"). */
function speakOnceDevice(text: string, lang: Language, rate: number, spec: VoiceSpec): Promise<void> {
  return new Promise((resolveRaw) => {
    if (!ttsSupported()) return resolveRaw()
    let done = false
    const resolve = () => {
      if (done) return
      done = true
      clearTimeout(safety)
      resolveRaw()
    }
    // ~13 characters per second at normal speed, plus slack for the voice to start
    const safety = setTimeout(resolve, (text.length / 13 / Math.max(0.5, rate)) * 1000 + 4000)
    speechSynthesis.cancel()
    const voice = pickVoiceFor(lang, spec.gender)
    const u = new SpeechSynthesisUtterance(humanize(text, voice?.lang ?? langCode(lang)))
    if (voice) u.voice = voice
    u.lang = voice?.lang ?? langCode(lang)
    u.rate = rate * 0.95 * (spec.rate ?? 1)
    u.pitch = spec.pitch ?? 1
    u.onend = () => resolve()
    u.onerror = () => resolve()
    speechSynthesis.speak(u)
  })
}

/** Speech-to-text. Returns a stop function. */
export function listen(
  lang: Language,
  handlers: { onText: (text: string, final: boolean) => void; onEnd?: () => void; onError?: (msg: string) => void },
  opts: { continuous?: boolean } = {},
) {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!SR) {
    handlers.onError?.('Speech recognition is not supported in this browser. Try Chrome or Edge.')
    return () => {}
  }
  const rec = new SR()
  rec.lang = lang === 'ur' ? 'ur-PK' : lang === 'roman' ? 'en-IN' : 'en-US'
  rec.interimResults = true
  rec.continuous = !!opts.continuous
  let finalText = ''
  rec.onresult = (e: any) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finalText += r[0].transcript + ' '
      else interim += r[0].transcript
    }
    handlers.onText((finalText + interim).trim(), !interim)
  }
  rec.onerror = (e: any) => {
    if (e.error === 'aborted') return
    handlers.onError?.(
      e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Microphone permission is blocked. Allow the mic for this site in your browser settings.'
        : e.error === 'no-speech'
          ? "Didn't hear anything — tap the mic and try again."
          : e.error === 'network'
            ? 'Speech recognition needs an internet connection.'
            : `Mic error: ${e.error}`,
    )
  }
  rec.onend = () => handlers.onEnd?.()
  try {
    rec.start()
  } catch (e) {
    handlers.onError?.(`Couldn't start the microphone: ${(e as Error).message}`)
    handlers.onEnd?.()
  }
  return () => {
    try {
      rec.stop()
    } catch {
      /* already stopped */
    }
  }
}

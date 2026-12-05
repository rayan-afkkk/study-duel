import { useEffect, useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import type { Language } from '@shared/schemas'
import { listen, sttSupported } from '@/lib/speech'
import { canRecord, startRecording, MAX_SECONDS, type Recording } from '@/lib/recorder'
import { callAi, friendlyAiError } from '@/lib/aiClient'
import { cn } from '@/lib/utils'

/**
 * Voice input. Records a short voice message and lets the AI write it out (works on every browser, understands
 * English, Urdu and Roman Urdu). Falls back to the browser's speech recognition only when recording isn't possible.
 */
export function MicButton({ lang, onText, className, continuous = true }: { lang: Language; onText: (text: string, final: boolean) => void; className?: string; continuous?: boolean }) {
  const [state, setState] = useState<'idle' | 'recording' | 'busy'>('idle')
  const [secs, setSecs] = useState(0)
  const rec = useRef<Recording | null>(null)
  const want = useRef(false)
  const stopListen = useRef<() => void>(undefined)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      rec.current?.cancel()
      stopListen.current?.()
    }
  }, [])
  useEffect(() => {
    if (state !== 'recording') return
    const started = Date.now()
    const t = setInterval(() => setSecs(Math.floor((Date.now() - started) / 1000)), 250)
    return () => clearInterval(t)
  }, [state])

  const record = canRecord()
  if (!record && !sttSupported()) return null

  const finish = async () => {
    const r = rec.current
    rec.current = null
    if (!r) return
    setState('busy')
    try {
      const audio = await r.stop()
      if (audio.seconds < 0.6) {
        toast("That was too short. Hold on a moment and speak, then tap stop.")
        return
      }
      const res = await callAi('transcribe', { images: [{ mimeType: audio.mimeType, data: audio.data }], language: lang }, { retries: 1 })
      const text = res.data.text.trim()
      if (!alive.current) return
      if (!text) toast("Didn't catch that. Try again a little closer to the mic.")
      else onText(text, true)
    } catch (e) {
      toast.error(friendlyAiError((e as Error).message))
    } finally {
      if (alive.current) setState('idle')
    }
  }

  const toggle = async () => {
    if (state === 'busy') return
    if (state === 'recording') {
      want.current = false
      if (rec.current) return void finish()
      stopListen.current?.()
      return setState('idle')
    }
    if (!record) {
      // old browsers: the browser's own dictation
      setState('recording')
      stopListen.current = listen(
        lang,
        {
          onText,
          onEnd: () => setState('idle'),
          onError: (m) => {
            toast.error(m)
            setState('idle')
          },
        },
        { continuous },
      )
      return
    }
    setSecs(0)
    setState('recording')
    want.current = true
    try {
      const r = await startRecording(() => void finish())
      // tapped stop (or left) while the mic was still starting
      if (!alive.current || !want.current) return r.cancel()
      rec.current = r
    } catch (e) {
      rec.current = null
      setState('idle')
      const name = (e as Error).name
      toast.error(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Microphone permission is blocked. Allow the mic for this site in your browser settings.'
          : name === 'NotFoundError'
            ? 'No microphone found on this device.'
            : `Couldn't start the microphone: ${(e as Error).message}`,
      )
    }
  }

  const label = state === 'recording' ? 'Stop and send voice' : state === 'busy' ? 'Writing out your voice…' : 'Record a voice message'
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={state === 'busy'}
      className={cn('relative flex h-12 w-12 items-center justify-center rounded-full transition', state === 'recording' ? 'bg-coral text-white' : 'bg-secondary hover:bg-accent', className)}
      aria-label={label}
      title={label}
      data-mic={state}
    >
      {state === 'recording' && <motion.span className="absolute inset-0 rounded-full bg-coral" animate={{ scale: [1, 1.5], opacity: [0.5, 0] }} transition={{ repeat: Infinity, duration: 1.2 }} />}
      {state === 'recording' && (
        <span className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-coral px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
          ● {secs}s{secs >= MAX_SECONDS - 10 ? ` / ${MAX_SECONDS}` : ''}
        </span>
      )}
      {state === 'busy' ? <Loader2 className="relative h-5 w-5 animate-spin" /> : state === 'recording' ? <Square className="relative h-4 w-4" /> : <Mic className="relative h-5 w-5" />}
    </button>
  )
}

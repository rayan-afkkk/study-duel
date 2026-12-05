import { useEffect, useMemo, useRef, useState } from 'react'
import type { Language } from '@shared/schemas'
import { loadVoices, pickVoiceFor, SpeechQueue, langCode, type SpeakItem } from '@/lib/speech'
import { getSettings, setSettings } from '@/lib/settings'
import { getTeacher } from '@/lib/teachers'

/** Sentence-by-sentence read-aloud with highlight index, speed control and mouth "pulse". */
export function useReadAloud(sentences: string[], lang: Language) {
  const [index, setIndex] = useState(-1)
  const [state, setState] = useState<'playing' | 'paused' | 'stopped'>('stopped')
  const [pulse, setPulse] = useState(0)
  const [rate, setRateState] = useState(getSettings().speechRate)
  const queue = useRef<SpeechQueue | null>(null)

  if (!queue.current) {
    queue.current = new SpeechQueue({
      onIndex: setIndex,
      onState: setState,
      onBoundary: () => setPulse((p) => p + 1),
    })
    queue.current.rate = rate
  }

  const key = useMemo(() => sentences.join('|'), [sentences])

  useEffect(() => {
    let cancelled = false
    // the natural cloud voice matches your chosen teacher (female / male)
    const t = getTeacher(getSettings().teacher)
    const build = (): SpeakItem[] => {
      const voice = pickVoiceFor(lang, t.voice)
      return sentences.map((text) => ({ text, voice, lang: langCode(lang), gender: t.voice, voiceId: t.voiceId, pitch: t.pitch }))
    }
    // load straight away so Play works at once; swap in the best device voice when the list arrives (if not playing)
    queue.current!.load(build())
    setIndex(-1)
    loadVoices().then(() => {
      if (!cancelled && queue.current!.status === 'stopped') queue.current!.load(build())
    })
    return () => {
      cancelled = true
      queue.current?.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang])

  return {
    index,
    state,
    pulse,
    rate,
    play: (from?: number) => queue.current!.play(from ?? (index >= 0 ? index : 0)),
    pause: () => queue.current!.pause(),
    resume: () => queue.current!.resume(),
    stop: () => {
      queue.current!.stop()
      setIndex(-1)
    },
    setRate: (r: number) => {
      setRateState(r)
      setSettings({ speechRate: r })
      queue.current!.setRate(r)
    },
  }
}

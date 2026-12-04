import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Download, ImageIcon, Info, Loader2, RefreshCw, Sparkles, X } from 'lucide-react'
import type { StudyDoc } from '@/lib/db'
import type { VisualPanel } from '@shared/schemas'
import { useAiTask } from '@/hooks/useAiTask'
import { useSettings } from '@/lib/settings'
import { P } from '@/lib/params'
import { getImage, getServerProblem, onServerProblem } from '@/lib/images'
import { AsyncState, GenerateCTA } from '@/components/AsyncState'
import { PageBadge } from '@/components/DocViewer'
import { Inline } from '@/components/RichText'
import { ReadAloudBar } from '@/components/ReadAloudBar'
import { useReadAloud } from '@/hooks/useReadAloud'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Pic = { status: 'waiting' | 'drawing' | 'done' | 'error'; url?: string; error?: string; variant: number; waitUntil?: number }

/** Draws the panels one at a time (kind to free rate limits), loading saved pictures instantly. */
function usePictures(docId: string, panels: VisualPanel[] | undefined) {
  const [pics, setPics] = useState<Pic[]>([])
  const queue = useRef<number[]>([])
  // each storyboard (and unmount) starts a new generation, so a picture that finishes late
  // for an OLD storyboard is never put on a panel of the new one
  const gen = useRef(0)
  const running = useRef<number | null>(null)
  const panelsRef = useRef(panels)
  panelsRef.current = panels
  const picsRef = useRef(pics)
  picsRef.current = pics

  const set = (i: number, p: Partial<Pic>) => setPics((list) => list.map((x, j) => (j === i ? { ...x, ...p } : x)))

  const pump = useCallback(async () => {
    const g = gen.current
    if (running.current === g) return
    running.current = g
    while (gen.current === g && queue.current.length) {
      const i = queue.current.shift()!
      const panel = panelsRef.current?.[i]
      if (!panel) continue
      const variant = picsRef.current[i]?.variant ?? 0
      set(i, { status: 'drawing', error: undefined, waitUntil: undefined })
      try {
        const url = await getImage(docId, panel.prompt, variant, (until) => gen.current === g && set(i, { waitUntil: until }))
        if (gen.current === g) set(i, { status: 'done', url, waitUntil: undefined })
      } catch (e) {
        if (gen.current === g) set(i, { status: 'error', error: (e as Error).message, waitUntil: undefined })
      }
    }
    if (running.current === g) running.current = null
  }, [docId])

  useEffect(() => {
    gen.current++
    if (!panels?.length) {
      setPics([])
      return
    }
    setPics(panels.map(() => ({ status: 'waiting', variant: 0 })))
    picsRef.current = panels.map(() => ({ status: 'waiting', variant: 0 }))
    queue.current = panels.map((_, i) => i)
    void pump()
    return () => {
      gen.current++
      queue.current = []
    }
  }, [panels, pump])

  const redraw = (i: number, fresh: boolean) => {
    const variant = fresh ? (picsRef.current[i]?.variant ?? 0) + 1 : picsRef.current[i]?.variant ?? 0
    picsRef.current = picsRef.current.map((x, j) => (j === i ? { ...x, variant } : x))
    setPics((list) => list.map((x, j) => (j === i ? { ...x, variant, status: 'waiting', error: undefined } : x)))
    if (!queue.current.includes(i)) queue.current.push(i)
    void pump()
  }
  return { pics, redraw }
}

export function VisualTab({ doc }: { doc: StudyDoc }) {
  const s = useSettings()
  const ai = useAiTask('visual', doc.id, P.visual(s))
  const urdu = s.language === 'ur'
  const panels = ai.data?.panels
  const { pics, redraw } = usePictures(doc.id, panels)
  const [zoom, setZoom] = useState<number | null>(null)
  const sentences = useMemo(() => panels?.map((p) => `${p.heading}. ${p.caption}`) ?? [], [panels])
  const reader = useReadAloud(sentences, s.language)
  const done = pics.filter((p) => p.status === 'done').length
  const drawing = pics.some((p) => p.status === 'waiting' || p.status === 'drawing')
  const [problem, setProblem] = useState(getServerProblem)
  useEffect(() => onServerProblem(() => setProblem(getServerProblem())), [])

  return (
    <AsyncState
      status={ai.status}
      error={ai.error}
      onRetry={() => ai.run()}
      messages={['Reading the chapter…', 'Planning the pictures…', 'Sketching the storyboard…', 'Picking the colours…']}
      idle={
        <GenerateCTA
          icon={<ImageIcon />}
          title="Explain it with pictures"
          desc="AI turns this chapter into a short illustrated story: one picture per big idea, each with a simple explanation of what you're looking at."
          onGenerate={() => ai.run()}
        />
      }
    >
      {ai.data && panels && (
        <div className="space-y-6">
          <div className="surface p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="section-label mb-2 flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5" /> Picture it
                </p>
                <h2 className={cn('text-4xl md:text-5xl', urdu && 'urdu')}>{ai.data.title}</h2>
                {ai.data.intro && <p className={cn('mt-3 max-w-2xl text-muted-foreground', urdu && 'urdu')}>{ai.data.intro}</p>}
              </div>
              <Button variant="ghost" size="sm" onClick={() => ai.regenerate()}>
                <RefreshCw /> New storyboard
              </Button>
            </div>
            {drawing && (
              <div className="mt-5 flex items-center gap-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-coral" />
                Drawing picture {Math.min(done + 1, panels.length)} of {panels.length}…
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-secondary">
                  <motion.div className="h-full bg-coral" animate={{ width: `${(done / panels.length) * 100}%` }} />
                </div>
              </div>
            )}
          </div>

          {problem && (
            <div className="flex items-start gap-3 rounded-2xl border border-gold/30 bg-gold-soft/40 p-4 text-sm" data-image-problem>
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
              <p>
                <span className="font-semibold">Using the free backup image service</span>, so pictures come one every ~45 seconds. The main image
                AI said: <span className="text-muted-foreground">{problem}</span>
              </p>
            </div>
          )}

          <ReadAloudBar ctrl={reader} total={sentences.length} label="Listen to the picture story" />

          <div className="grid gap-6 md:grid-cols-2">
            {panels.map((p, i) => (
              <motion.article
                key={i}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
                className={cn('surface overflow-hidden p-0 transition', reader.index === i && 'ring-2 ring-gold', i === 0 && panels.length % 2 === 1 && 'md:col-span-2')}
                data-panel
              >
                <PanelImage
                  pic={pics[i]}
                  alt={p.heading}
                  wide={i === 0 && panels.length % 2 === 1}
                  onZoom={() => setZoom(i)}
                  onRetry={() => redraw(i, false)}
                  onBroken={() => redraw(i, true)}
                />
                <div className="p-5 md:p-6">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-coral text-sm font-bold text-white">{i + 1}</span>
                    <h3 className={cn('flex-1 text-2xl leading-tight md:text-3xl', urdu && 'urdu')}>{p.heading}</h3>
                    <PageBadge page={p.page} docId={doc.id} />
                  </div>
                  <p className={cn('mt-3 text-[15px] leading-relaxed text-foreground/85', urdu && 'urdu')}>
                    <Inline text={p.caption} />
                  </p>
                  <div className="mt-4 flex justify-end">
                    <Button variant="ghost" size="sm" disabled={pics[i]?.status === 'drawing' || pics[i]?.status === 'waiting'} onClick={() => redraw(i, true)}>
                      <RefreshCw /> New picture
                    </Button>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>

          <AnimatePresence>
            {zoom !== null && (
              <Lightbox
                panels={panels}
                pics={pics}
                index={zoom}
                urdu={urdu}
                onIndex={setZoom}
                onClose={() => setZoom(null)}
              />
            )}
          </AnimatePresence>
        </div>
      )}
    </AsyncState>
  )
}

function PanelImage({ pic, alt, wide, onZoom, onRetry, onBroken }: { pic?: Pic; alt: string; wide?: boolean; onZoom: () => void; onRetry: () => void; onBroken: () => void }) {
  const [loaded, setLoaded] = useState(false)
  // a saved picture that no longer loads (e.g. an old link from the free service while offline)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    setLoaded(false)
    setBroken(false)
  }, [pic?.url])
  const failed = pic?.status === 'error' || broken
  return (
    <div className={cn('relative w-full overflow-hidden bg-secondary/60', wide ? 'aspect-[16/9]' : 'aspect-[4/3]')}>
      {pic?.url && !broken && (
        <button onClick={onZoom} className="block h-full w-full" aria-label={`Enlarge picture: ${alt}`}>
          <img src={pic.url} alt={alt} onLoad={() => setLoaded(true)} onError={() => setBroken(true)} className={cn('h-full w-full object-cover transition duration-700', loaded ? 'scale-100 opacity-100' : 'scale-105 opacity-0')} />
        </button>
      )}
      {(!pic || pic.status === 'waiting' || pic.status === 'drawing' || (pic.url && !loaded)) && !failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-secondary via-card to-secondary" />
          <motion.div className="relative text-coral" animate={{ rotate: [0, -12, 12, 0] }} transition={{ repeat: Infinity, duration: 1.6 }}>
            <ImageIcon className="h-8 w-8" />
          </motion.div>
          <span className="relative">{pic?.waitUntil ? <Countdown until={pic.waitUntil} /> : pic?.status === 'drawing' ? 'Drawing…' : 'Waiting its turn…'}</span>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
          <p>{broken ? 'This picture could not be loaded.' : `Couldn’t draw this one. ${pic?.error ?? ''}`}</p>
          <Button variant="secondary" size="sm" onClick={broken ? onBroken : onRetry}>
            <RefreshCw /> Try again
          </Button>
        </div>
      )}
    </div>
  )
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.ceil((until - now) / 1000))
  return <>{s > 0 ? `Free image service: next picture in ${s}s` : 'Drawing…'}</>
}

function Lightbox({ panels, pics, index, urdu, onIndex, onClose }: { panels: VisualPanel[]; pics: Pic[]; index: number; urdu: boolean; onIndex: (i: number) => void; onClose: () => void }) {
  const p = panels[index]
  const pic = pics[index]
  const go = (d: number) => onIndex((index + d + panels.length) % panels.length)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4 backdrop-blur"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute right-4 top-4 flex gap-2">
        {pic?.url && (
          <a
            href={pic.url}
            download={`${p.heading.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'picture'}.png`}
            // pictures from the free service live on another site, where "download" is ignored: open them in a new tab instead of leaving the app
            target={pic.url.startsWith('blob:') ? undefined : '_blank'}
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20" aria-label="Download picture">
            <Download className="h-5 w-5" />
          </a>
        )}
        <button className="rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20" aria-label="Close" onClick={onClose}>
          <X className="h-5 w-5" />
        </button>
      </div>
      <motion.div key={index} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="flex max-h-full w-full max-w-5xl flex-col items-center" onClick={(e) => e.stopPropagation()}>
        {pic?.url ? <img src={pic.url} alt={p.heading} className="max-h-[70vh] w-auto rounded-2xl object-contain" /> : <div className="flex aspect-[4/3] w-full max-w-3xl items-center justify-center rounded-2xl bg-white/5 text-white/60">Still drawing…</div>}
        <div className="mt-5 max-w-3xl text-center text-white">
          <p className="text-sm text-white/50">
            {index + 1} / {panels.length}
          </p>
          <h3 className={cn('mt-1 text-3xl', urdu && 'urdu')}>{p.heading}</h3>
          <p className={cn('mt-2 text-white/80', urdu && 'urdu')}>
            <Inline text={p.caption} />
          </p>
        </div>
      </motion.div>
      {panels.length > 1 && (
        <>
          <button onClick={(e) => (e.stopPropagation(), go(-1))} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Previous picture">
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button onClick={(e) => (e.stopPropagation(), go(1))} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Next picture">
            <ChevronRight className="h-6 w-6" />
          </button>
        </>
      )}
    </motion.div>
  )
}

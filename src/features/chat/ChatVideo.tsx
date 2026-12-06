import { useEffect, useState } from 'react'
import { Clapperboard, Loader2, RefreshCw, VideoOff } from 'lucide-react'
import { getVideo, type VideoProgress } from '@/lib/videos'

/** A short video the chat teacher made. It keeps being made in the background if you close the chat. */
export function ChatVideo({ prompt }: { prompt: string }) {
  const [fresh, setFresh] = useState(0)
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<string>()
  const [prog, setProg] = useState<VideoProgress>()
  const [, tick] = useState(0)

  useEffect(() => {
    let live = true
    setUrl(undefined)
    setError(undefined)
    getVideo(prompt, fresh > 0, (p) => live && setProg(p))
      .then((u) => live && setUrl(u))
      .catch((e) => live && setError((e as Error).message))
    return () => {
      live = false
    }
  }, [prompt, fresh])

  // the elapsed-time counter
  useEffect(() => {
    if (url || error) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [url, error])

  if (error)
    return (
      <div className="mt-3 flex items-center gap-2 rounded-2xl border border-dashed p-3 text-xs text-muted-foreground" data-chat-video="error">
        <VideoOff className="h-4 w-4 shrink-0" /> <span className="min-w-0">{error}</span>
        <button onClick={() => setFresh((n) => n + 1)} className="ml-auto flex shrink-0 items-center gap-1 font-semibold text-coral">
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </div>
    )
  if (!url) {
    const secs = prog ? Math.max(0, Math.floor((Date.now() - prog.startedAt) / 1000)) : 0
    const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
    return (
      <div className="mt-3 flex aspect-video w-full max-w-sm flex-col items-center justify-center gap-2 rounded-2xl bg-background/60 p-4 text-center text-xs text-muted-foreground" data-chat-video="making">
        <Clapperboard className="h-6 w-6 text-coral" />
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {prog?.state === 'downloading' ? 'Almost ready…' : 'Making your video…'} <span className="tabular-nums">{clock}</span>
        </span>
        <span>This takes a minute or two. You can keep studying, it carries on in the background.</span>
      </div>
    )
  }
  return (
    <div className="mt-3" data-chat-video="done">
      <video src={url} controls playsInline autoPlay muted loop className="w-full max-w-sm rounded-2xl bg-black" />
      <button onClick={() => setFresh((n) => n + 1)} className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <RefreshCw className="h-3 w-3" /> Make a new version
      </button>
    </div>
  )
}

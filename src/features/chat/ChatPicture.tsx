import { useEffect, useState } from 'react'
import { ImageOff, Loader2, RefreshCw } from 'lucide-react'
import { getImage } from '@/lib/images'
import { cn } from '@/lib/utils'

const STYLE =
  'Clean educational diagram for a school student: flat vector style, bright friendly colours, plain white background, clear short English labels in a simple sans-serif font, no other text, centred.'

/** A picture the chat teacher drew. Saved on the device, so it's still there after a refresh. */
export function ChatPicture({ prompt }: { prompt: string }) {
  const [variant, setVariant] = useState(0)
  const [state, setState] = useState<{ url?: string; error?: string }>({})
  const [big, setBig] = useState(false)
  useEffect(() => {
    let live = true
    setState({})
    getImage('chat', `${prompt}\n${STYLE}`, variant)
      .then((url) => live && setState({ url }))
      .catch((e) => live && setState({ error: (e as Error).message }))
    return () => {
      live = false
    }
  }, [prompt, variant])

  if (state.error)
    return (
      <div className="mt-3 flex items-center gap-2 rounded-2xl border border-dashed p-3 text-xs text-muted-foreground" data-chat-picture="error">
        <ImageOff className="h-4 w-4 shrink-0" /> Couldn't draw this picture right now.
        <button onClick={() => setVariant((v) => v + 1)} className="ml-auto flex items-center gap-1 font-semibold text-coral">
          <RefreshCw className="h-3.5 w-3.5" /> Try again
        </button>
      </div>
    )
  if (!state.url)
    return (
      <div className="mt-3 flex aspect-[4/3] w-full max-w-sm flex-col items-center justify-center gap-2 rounded-2xl bg-background/60 text-xs text-muted-foreground" data-chat-picture="drawing">
        <Loader2 className="h-5 w-5 animate-spin" /> Drawing…
      </div>
    )
  return (
    <div className="mt-3" data-chat-picture="done">
      <button onClick={() => setBig(!big)} className="block w-full" aria-label={big ? 'Make picture smaller' : 'Make picture bigger'}>
        <img src={state.url} alt={prompt.slice(0, 120)} className={cn('w-full rounded-2xl bg-white object-contain transition-all', big ? 'max-h-[80vh]' : 'max-h-72 max-w-sm')} />
      </button>
      <button onClick={() => setVariant((v) => v + 1)} className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <RefreshCw className="h-3 w-3" /> Draw it again
      </button>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Expand,
  Hand,
  LayoutGrid,
  MessageCircle,
  Minimize2,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Send,
  Smile,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react'
import type { User } from 'firebase/auth'
import { useAuth } from '@/lib/firebase'
import { useCall } from '@/components/call/CallProvider'
import { MAX_CALL, watchCall, type CallParticipant } from '@/lib/call/CallManager'
import { myGroupsQuery, recentMessagesQuery, sendMessage, type ChatMessage, type Group } from '@/lib/groups'
import { useCollection } from '@/hooks/useFirestore'
import { SignInCard } from '@/components/SignInCard'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn, shortName } from '@/lib/utils'

const REACTIONS = ['👍', '😂', '🎉', '❤️', '👏', '🤯']

function Video_({ stream, mirror, contain, className }: { stream: MediaStream; mirror?: boolean; contain?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])
  return <video ref={ref} autoPlay playsInline muted className={cn('h-full w-full', contain ? 'object-contain' : 'object-cover', mirror && '-scale-x-100', className)} />
}

/** One person: their camera, or a big initial; name, mic, raised hand and reactions on top. */
function Tile({ p, speaking, big, onFocus }: { p: CallParticipant; speaking: boolean; big?: boolean; onFocus?: () => void }) {
  const self = p.connection === 'self'
  return (
    <div
      onDoubleClick={onFocus}
      className={cn('relative h-full min-h-0 w-full overflow-hidden rounded-2xl bg-zinc-900 transition-shadow', speaking && 'ring-[3px] ring-emerald-400')}
      data-call-tile={self ? 'self' : 'remote'}
    >
      {p.video ? (
        <Video_ stream={p.video} mirror={self} />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-950">
          {p.photo ? (
            <img src={p.photo} referrerPolicy="no-referrer" alt="" className={cn('rounded-full object-cover', big ? 'h-28 w-28' : 'h-16 w-16')} />
          ) : (
            <span className={cn('flex items-center justify-center rounded-full bg-ocean font-semibold text-foreground', big ? 'h-28 w-28 text-4xl' : 'h-16 w-16 text-2xl')}>
              {p.name.slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
      )}
      <span className="absolute bottom-2 left-2 flex max-w-[85%] items-center gap-1.5 truncate rounded-full bg-black/65 px-2.5 py-1 text-xs text-white">
        {p.muted ? <MicOff className="h-3 w-3 shrink-0 text-red-400" /> : <Mic className="h-3 w-3 shrink-0" />}
        {self ? 'You' : shortName(p.name)}
      </span>
      {p.hand && <span className="absolute right-2 top-2 rounded-full bg-amber-400 px-2 py-1 text-sm">✋</span>}
      {!self && p.connection !== 'connected' && <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] text-amber-300">{p.connection}…</span>}
      <AnimatePresence>
        {p.reaction && (
          <motion.span
            key={p.reaction.at}
            initial={{ opacity: 0, y: 20, scale: 0.6 }}
            animate={{ opacity: 1, y: -10, scale: 1.2 }}
            exit={{ opacity: 0, y: -40 }}
            className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 text-5xl"
          >
            {p.reaction.emoji}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  )
}

function useTimer(from?: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (!from) return '00:00'
  const s = Math.max(0, Math.floor((now - from) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** In-call chat: the group's own chat, so messages stay after the call. */
function CallChat({ gid, user }: { gid: string; user: User }) {
  const msgs = useCollection<ChatMessage>(recentMessagesQuery(gid), [gid])
  const [text, setText] = useState('')
  const list = useMemo(() => [...(msgs.data ?? [])].reverse().slice(-60), [msgs.data])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [list.length])
  const send = () => {
    const t = text.trim()
    if (!t) return
    setText('')
    sendMessage(gid, user, t).catch(() => setText(t))
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 text-sm">
        {list.length === 0 && <p className="text-xs text-zinc-500">No messages yet. Say hi 👋</p>}
        {list.map((m) => (
          <p key={m.id} className="break-words">
            <b className={m.authorId === user.uid ? 'text-coral' : 'text-sky-300'}>{m.authorId === user.uid ? 'You' : shortName(m.authorName)}:</b> {m.text}
          </p>
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message everyone…" aria-label="Message everyone" className="min-w-0 flex-1 rounded-full bg-zinc-800 px-4 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-coral/50" />
        <button type="submit" className="flex h-9 w-9 items-center justify-center rounded-full bg-coral text-white" aria-label="Send to everyone">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  )
}

function BarButton({ on, danger, label, short, onClick, children, active }: { on?: boolean; danger?: boolean; label: string; short?: string; onClick: () => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button onClick={onClick} className="flex w-11 shrink-0 flex-col items-center gap-1 text-[10px] text-zinc-300 sm:w-16 sm:text-[11px]" aria-label={label} aria-pressed={active}>
      <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl transition sm:h-12 sm:w-12', danger ? 'bg-red-500 text-white' : on ? 'bg-emerald-600 text-white' : active ? 'bg-zinc-600 text-white' : 'bg-zinc-800 hover:bg-zinc-700')}>
        {children}
      </span>
      <span className="w-full truncate text-center">{short ?? label}</span>
    </button>
  )
}

/** The full Zoom-style call screen. */
function CallStage({ user }: { user: User }) {
  const call = useCall()
  const { state } = call
  const [layout, setLayout] = useState<'gallery' | 'speaker'>('gallery')
  const [side, setSide] = useState<'people' | 'chat' | null>(null)
  const [emojis, setEmojis] = useState(false)
  const [pinned, setPinned] = useState<string | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const nav = useNavigate()
  const time = useTimer(state.joinedAt)
  const people = state.participants
  const sharer = people.find((p) => p.screen)
  const focus = people.find((p) => p.uid === pinned) ?? people.find((p) => p.uid === state.activeSpeaker && p.connection !== 'self') ?? people.find((p) => p.connection !== 'self') ?? people[0]
  const cols = people.length <= 1 ? 1 : people.length <= 4 ? 2 : people.length <= 6 ? 3 : 4
  const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen?.())?.catch?.(() => {})

  return (
    <div ref={stage} className="fixed inset-0 z-[55] flex flex-col bg-zinc-950 text-white" data-call-stage>
      {/* top bar */}
      <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
        </span>
        <b className="truncate">{call.groupName ?? 'Group call'}</b>
        <span className="tabular-nums text-sm text-zinc-400">{time}</span>
        <span className="hidden text-xs text-zinc-500 sm:inline">
          {people.length}/{MAX_CALL} people
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={() => setLayout(layout === 'gallery' ? 'speaker' : 'gallery')} className="flex items-center gap-1.5 rounded-full bg-zinc-800 px-3 py-1.5 text-xs hover:bg-zinc-700" aria-label="Switch layout">
            <LayoutGrid className="h-3.5 w-3.5" /> {layout === 'gallery' ? 'Speaker view' : 'Gallery view'}
          </button>
          <button onClick={() => nav('/')} className="flex items-center gap-1.5 rounded-full bg-zinc-800 px-3 py-1.5 text-xs hover:bg-zinc-700" aria-label="Keep studying (minimise call)" title="Keep studying while the call stays on">
            <Minimize2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Keep studying</span>
          </button>
          <button onClick={full} className="hidden rounded-full bg-zinc-800 p-2 hover:bg-zinc-700 sm:block" aria-label="Full screen">
            <Expand className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {state.audioBlocked && (
        <button onClick={() => call.manager?.unlockAudio()} className="flex items-center justify-center gap-2 bg-amber-400 px-4 py-2 text-sm font-semibold text-black">
          <Volume2 className="h-4 w-4" /> Tap to hear your friends
        </button>
      )}

      <div className="flex min-h-0 flex-1">
        {/* stage */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
          {sharer?.screen ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-black">
                <Video_ stream={sharer.screen} contain />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/65 px-2.5 py-1 text-xs">🖥 {sharer.connection === 'self' ? 'You are sharing' : `${shortName(sharer.name)}'s screen`}</span>
              </div>
              <div className="flex h-28 shrink-0 gap-3 overflow-x-auto lg:h-auto lg:w-56 lg:flex-col lg:overflow-y-auto">
                {people.map((p) => (
                  <div key={p.uid} className="aspect-video h-full shrink-0 lg:h-auto lg:w-full">
                    <Tile p={p} speaking={state.activeSpeaker === p.uid} />
                  </div>
                ))}
              </div>
            </div>
          ) : layout === 'speaker' && focus ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="min-h-0 flex-1">
                <Tile p={focus} speaking={state.activeSpeaker === focus.uid} big />
              </div>
              <div className="flex h-24 shrink-0 gap-3 overflow-x-auto sm:h-28">
                {people
                  .filter((p) => p.uid !== focus.uid)
                  .map((p) => (
                    <button key={p.uid} onClick={() => setPinned(p.uid)} className="aspect-video h-full shrink-0" aria-label={`Show ${p.name} big`}>
                      <Tile p={p} speaking={state.activeSpeaker === p.uid} />
                    </button>
                  ))}
              </div>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 auto-rows-fr gap-3" style={{ gridTemplateColumns: `repeat(${people.length <= 3 ? 1 : 2}, minmax(0,1fr))` }} data-gallery>
              <style>{`@media (min-width: 768px){[data-gallery]{grid-template-columns:repeat(${cols},minmax(0,1fr)) !important}}`}</style>
              {people.map((p) => (
                <Tile
                  key={p.uid}
                  p={p}
                  speaking={state.activeSpeaker === p.uid}
                  big={people.length <= 2}
                  onFocus={() => {
                    setPinned(p.uid)
                    setLayout('speaker')
                  }}
                />
              ))}
              {people.length <= 1 && state.status === 'in-call' && (
                <div className="flex items-center justify-center rounded-2xl border border-dashed border-zinc-700 p-6 text-center text-sm text-zinc-400">Waiting for friends to join… share the group code so they can hop in.</div>
              )}
            </div>
          )}
        </div>

        {/* side panel */}
        {side && (
          <div className="fixed inset-x-0 bottom-[92px] top-14 z-10 flex flex-col border-l border-zinc-800 bg-zinc-900 p-4 md:static md:w-80" data-call-side>
            <div className="mb-3 flex items-center justify-between">
              <b>{side === 'people' ? `Participants (${people.length})` : 'Chat'}</b>
              <button onClick={() => setSide(null)} className="rounded-full p-1.5 hover:bg-zinc-800" aria-label="Close panel">
                <X className="h-4 w-4" />
              </button>
            </div>
            {side === 'people' ? (
              <div className="space-y-1 overflow-y-auto">
                {people.map((p) => (
                  <div key={p.uid} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-zinc-800">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-ocean text-sm font-semibold text-foreground">
                      {p.photo ? <img src={p.photo} referrerPolicy="no-referrer" alt="" className="h-full w-full object-cover" /> : p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {p.connection === 'self' ? `${p.name} (you)` : p.name} {p.hand && '✋'}
                    </span>
                    {p.muted ? <MicOff className="h-4 w-4 text-red-400" /> : <Mic className="h-4 w-4 text-zinc-400" />}
                    {p.video ? <Video className="h-4 w-4 text-zinc-400" /> : <VideoOff className="h-4 w-4 text-zinc-600" />}
                  </div>
                ))}
              </div>
            ) : (
              call.groupId && <CallChat gid={call.groupId} user={user} />
            )}
          </div>
        )}
      </div>

      {/* reactions picker */}
      <AnimatePresence>
        {emojis && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="absolute bottom-[100px] left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-full bg-zinc-800 p-2 shadow-2xl">
            {REACTIONS.map((e) => (
              <button
                key={e}
                onClick={() => {
                  call.react(e)
                  setEmojis(false)
                }}
                className="rounded-full p-2 text-2xl transition hover:scale-125 hover:bg-zinc-700"
                aria-label={`React ${e}`}
              >
                {e}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* bottom bar */}
      <div className="flex items-center justify-center gap-0.5 overflow-x-auto border-t border-zinc-800 bg-black px-2 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:gap-2" data-call-bar>
        <BarButton label={state.muted ? 'Unmute' : 'Mute'} onClick={call.toggleMute} danger={state.muted}>
          {state.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </BarButton>
        <BarButton label={state.camera ? 'Stop video' : 'Start video'} short="Video" onClick={call.toggleCamera} on={state.camera}>
          {state.camera ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
        </BarButton>
        {canShare && (
          <BarButton label={state.sharing ? 'Stop share' : 'Share'} onClick={call.toggleShare} on={state.sharing}>
            {state.sharing ? <MonitorX className="h-5 w-5" /> : <MonitorUp className="h-5 w-5" />}
          </BarButton>
        )}
        <BarButton label="People" onClick={() => setSide(side === 'people' ? null : 'people')} active={side === 'people'}>
          <Users className="h-5 w-5" />
        </BarButton>
        <BarButton label="Chat" onClick={() => setSide(side === 'chat' ? null : 'chat')} active={side === 'chat'}>
          <MessageCircle className="h-5 w-5" />
        </BarButton>
        <BarButton label="React" onClick={() => setEmojis(!emojis)} active={emojis}>
          <Smile className="h-5 w-5" />
        </BarButton>
        <BarButton label={state.hand ? 'Lower hand' : 'Raise hand'} short={state.hand ? 'Lower' : 'Hand'} onClick={call.toggleHand} active={state.hand}>
          <Hand className="h-5 w-5" />
        </BarButton>
        <button onClick={() => call.leave()} className="ml-1 flex h-10 shrink-0 items-center gap-2 rounded-2xl bg-red-500 px-2.5 text-sm font-bold text-white sm:ml-4 sm:h-12 sm:px-6" aria-label="Leave call">
          <PhoneOff className="h-5 w-5" /> <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </div>
  )
}

/** A group in the lobby: live status and start / join buttons. */
function GroupRow({ g }: { g: Group & { id: string } }) {
  const call = useCall()
  const [live, setLive] = useState(0)
  useEffect(() => watchCall(g.id, setLive), [g.id])
  const busy = call.state.status === 'joining'
  return (
    <div className={cn('surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center', live > 0 && 'border-emerald-500/50')} data-call-group={g.name}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary text-2xl">{g.emoji ?? '📚'}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-bold">{g.name}</p>
        <p className="text-sm text-muted-foreground">
          {live > 0 ? (
            <span className="font-semibold text-emerald-500">● Live now · {live} in the call</span>
          ) : (
            `${g.memberIds.length} ${g.memberIds.length === 1 ? 'member' : 'members'} · no call right now`
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {live > 0 ? (
          <>
            <Button variant="coral" disabled={busy} onClick={() => call.start(g.id, g.name, { video: true })}>
              <Video /> Join with video
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => call.start(g.id, g.name)}>
              <Mic /> Join audio only
            </Button>
          </>
        ) : (
          <>
            <Button variant="coral" disabled={busy} onClick={() => call.start(g.id, g.name, { video: true })}>
              <Video /> Start video call
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => call.start(g.id, g.name)}>
              <Mic /> Audio only
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** Camera + mic check before joining. */
function DeviceCheck() {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [err, setErr] = useState<string>()
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream])
  const test = async () => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop())
      return setStream(null)
    }
    try {
      setErr(undefined)
      setStream(await navigator.mediaDevices.getUserMedia({ video: true, audio: true }))
    } catch {
      setErr('Camera or microphone is blocked. Allow them in your browser settings.')
    }
  }
  return (
    <div className="surface flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl bg-zinc-900 sm:w-56">
        {stream ? <Video_ stream={stream} mirror /> : <span className="flex h-full items-center justify-center text-xs text-zinc-500">Camera preview</span>}
      </div>
      <div className="flex-1">
        <p className="font-bold">Check your camera and mic</p>
        <p className="text-sm text-muted-foreground">See yourself before you join. Nothing is sent until you start or join a call.</p>
        {err && <p className="mt-1 text-sm text-coral">{err}</p>}
      </div>
      <Button variant="secondary" onClick={test}>
        {stream ? <Square /> : <Video />} {stream ? 'Stop test' : 'Test camera & mic'}
      </Button>
    </div>
  )
}

/** Calls tab: lobby of your groups, and the full call screen while you're in a call. */
export default function CallsPage() {
  const { user, loading } = useAuth()
  const call = useCall()
  const groups = useCollection<Group>(user ? myGroupsQuery(user.uid) : null, [user?.uid])

  if (loading) return <Skeleton className="h-64" />
  if (!user)
    return (
      <>
        <PageHeader title="Calls" subtitle="Video calls with your study group: cameras, screen sharing, chat and reactions." />
        <SignInCard />
      </>
    )
  if (call.state.status !== 'idle') return <CallStage user={user} />

  return (
    <div>
      <PageHeader title="Calls" subtitle={`Study together on video. Up to ${MAX_CALL} people per call, with screen sharing, chat and reactions.`} />
      <div className="space-y-3">
        {groups.loading && <Skeleton className="h-24" />}
        {groups.data?.length === 0 && (
          <div className="dashed-card p-6 text-center">
            <p className="font-semibold">You're not in a group yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Calls happen inside a study group.</p>
            <Link to="/groups" className="mt-3 inline-block">
              <Button variant="coral">Create or join a group</Button>
            </Link>
          </div>
        )}
        {groups.data?.map((g) => (
          <GroupRow key={g.id} g={g} />
        ))}
      </div>
      <div className="mt-6">
        <DeviceCheck />
      </div>
    </div>
  )
}

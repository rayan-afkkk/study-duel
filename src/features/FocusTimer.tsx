import { useEffect, useRef, useState } from 'react'
import { Coffee, Pause, Play, RotateCcw, Timer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { awardXp, incMeta } from '@/lib/progress'
import { sfx } from '@/lib/sfx'
import { cn } from '@/lib/utils'

/**
 * Personal Pomodoro timer for the Home screen. Its state lives in localStorage as an end time, so it keeps
 * counting while you study in other tabs or pages, and a finished session is credited once (+25 XP).
 */
type Phase = 'focus' | 'break'
interface TimerState {
  phase: Phase
  focusMin: number
  /** running: when it ends; paused/idle: null */
  endsAt: number | null
  /** paused: ms left; idle: null */
  leftMs: number | null
  /** id of the last session already credited */
  credited?: number
}

const KEY = 'sd-focus-timer'
/** sessions already handled in this tab (effects can run twice in development) */
const handled = new Set<number>()
const PRESETS = [15, 25, 50]
const breakFor = (focusMin: number) => (focusMin >= 50 ? 10 : 5)
const fresh = (focusMin = 25): TimerState => ({ phase: 'focus', focusMin, endsAt: null, leftMs: null })

function load(): TimerState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TimerState | null
    return s && PRESETS.includes(s.focusMin) ? s : fresh()
  } catch {
    return fresh()
  }
}
function save(s: TimerState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage blocked: the timer still works while this page is open */
  }
}

const total = (s: TimerState) => (s.phase === 'focus' ? s.focusMin : breakFor(s.focusMin)) * 60_000
const leftOf = (s: TimerState, now: number) => (s.endsAt != null ? Math.max(0, s.endsAt - now) : s.leftMs ?? total(s))
const fmt = (ms: number) => {
  const sec = Math.ceil(ms / 1000)
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
}

export function FocusTimer() {
  const [s, setS] = useState<TimerState>(load)
  const [now, setNow] = useState(Date.now())
  const sRef = useRef(s)
  sRef.current = s
  const update = (next: TimerState) => {
    save(next)
    setS(next)
  }

  const running = s.endsAt != null
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [running])

  // a session ended (now, or while you were on another page)
  useEffect(() => {
    const cur = sRef.current
    if (cur.endsAt == null || now < cur.endsAt) return
    const id = cur.endsAt
    if (handled.has(id)) return
    handled.add(id)
    if (cur.phase === 'focus') {
      if (cur.credited !== id) {
        awardXp(25, 'Focus session').catch(() => {})
        incMeta('focusMinutes', cur.focusMin).catch(() => {})
        toast.success(`Focus session done! +25 XP. Take a ${breakFor(cur.focusMin)}-minute break.`)
      }
      sfx.win()
      update({ ...cur, phase: 'break', endsAt: Date.now() + breakFor(cur.focusMin) * 60_000, leftMs: null, credited: id })
    } else {
      sfx.correct()
      toast('Break over. Ready for another focus session?')
      update({ ...fresh(cur.focusMin), credited: cur.credited })
    }
  }, [now])

  const left = leftOf(s, now)
  const pct = 1 - left / total(s)
  const start = () => update({ ...s, endsAt: Date.now() + left, leftMs: null })
  const pause = () => update({ ...s, endsAt: null, leftMs: left })
  const reset = () => update({ ...fresh(s.focusMin), credited: s.credited })
  const pick = (m: number) => !running && update({ ...fresh(m), credited: s.credited })

  const R = 46
  const C = 2 * Math.PI * R
  const onBreak = s.phase === 'break'

  return (
    <div className="surface flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6" data-focus-timer>
      <div className="relative mx-auto h-32 w-32 shrink-0 sm:mx-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={R} fill="none" stroke="hsl(var(--secondary))" strokeWidth="7" />
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke={onBreak ? 'hsl(var(--success))' : 'hsl(var(--coral))'}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - pct)}
            style={{ transition: 'stroke-dashoffset 0.5s linear' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold tabular-nums" aria-live="polite">
            {fmt(left)}
          </span>
          <span className="text-[11px] text-muted-foreground">{onBreak ? 'Break' : running ? 'Focusing' : s.leftMs != null ? 'Paused' : 'Ready'}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
        <div>
          <p className="flex items-center justify-center gap-2 font-semibold sm:justify-start">
            {onBreak ? <Coffee className="h-4 w-4 text-success" /> : <Timer className="h-4 w-4 text-coral" />} Focus timer
          </p>
          <p className="text-sm text-muted-foreground">
            {onBreak ? 'Stretch, drink water, rest your eyes.' : 'Study without your phone until the timer ends. Each finished session earns +25 XP.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          {!onBreak &&
            PRESETS.map((m) => (
              <button
                key={m}
                onClick={() => pick(m)}
                disabled={running}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50',
                  s.focusMin === m ? 'border-coral bg-coral-soft text-coral' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m} min
              </button>
            ))}
          {running ? (
            <Button size="sm" variant="secondary" onClick={pause}>
              <Pause /> Pause
            </Button>
          ) : (
            <Button size="sm" variant="coral" onClick={start}>
              <Play /> {s.leftMs != null ? 'Resume' : onBreak ? 'Start break' : 'Start focus'}
            </Button>
          )}
          {(running || s.leftMs != null || onBreak) && (
            <Button size="sm" variant="ghost" onClick={reset} aria-label="Reset timer">
              <RotateCcw /> Reset
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

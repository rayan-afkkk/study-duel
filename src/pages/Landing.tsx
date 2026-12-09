import { motion, useReducedMotion } from 'framer-motion'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpenCheck,
  Camera,
  CheckCircle2,
  FileText,
  FlaskConical,
  Hand,
  Headphones,
  Layers,
  ListChecks,
  Map as MapIcon,
  MessageCircle,
  Mic,
  MonitorUp,
  NotebookPen,
  PenLine,
  Sparkles,
  Swords,
  Trophy,
  Upload,
  Users,
  Video,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/layout/AppShell'
import { TeacherFace } from '@/components/TeacherFace'
import { InAppBrowserNotice } from '@/components/InAppBrowserNotice'
import { tryLoadDemo, DEMO_ID } from '@/lib/demo'
import { displayName, signInWithGoogle, useAuth } from '@/lib/firebase'
import { getTeacher, TEACHERS, TIER_LABEL, type Tier } from '@/lib/teachers'
import { cn, shortName } from '@/lib/utils'

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

const TIER_STYLE: Record<Tier, string> = {
  rookie: 'bg-zinc-600 text-white',
  pro: 'bg-emerald-700 text-white',
  expert: 'bg-violet-600 text-white',
  legend: 'bg-gradient-to-r from-amber-400 to-orange-500 text-black',
}

const STATS = [
  ['10', 'study tools per chapter'],
  ['9', 'AI teachers to pick from'],
  ['3', 'languages, including Urdu'],
  ['10', 'friends per study group'],
  ['8', 'people on a video call'],
]

const ANSWER = 'That’s inertia! Your body wants to keep moving forward, but the bus stops under you. Here’s a drawing:'

/** The hero picture: a phone running StudyDuel, with the teacher answering and drawing. */
function PhoneMock() {
  const reduce = useReducedMotion()
  const bruce = getTeacher('gamma')
  const [n, setN] = useState(reduce ? ANSWER.length : 0)
  useEffect(() => {
    if (reduce) return
    const start = setTimeout(() => {
      const t = setInterval(() => setN((x) => (x >= ANSWER.length ? (clearInterval(t), x) : x + 2)), 35)
    }, 900)
    return () => clearTimeout(start)
  }, [reduce])
  const done = n >= ANSWER.length
  return (
    <div className="relative mx-auto w-[290px] rounded-[2.6rem] border-[10px] border-zinc-900 bg-card shadow-2xl shadow-black/40 ring-1 ring-white/10" aria-hidden>
      <div className="mx-auto mt-2 h-5 w-24 rounded-full bg-zinc-900" />
      <div className="flex items-center gap-2.5 border-b px-4 pb-3 pt-2">
        <span className="overflow-hidden rounded-full">
          <TeacherFace teacher={bruce} size={34} speaking={!done} />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="text-sm font-bold">Dr. Bruce</p>
          <p className="text-[11px] text-emerald-500">{done ? 'online' : 'typing…'}</p>
        </div>
      </div>
      <div className="space-y-2.5 px-3 py-3 text-[13px] leading-snug">
        <div className="ml-auto flex w-fit max-w-[85%] items-center gap-1.5 rounded-2xl rounded-br-md bg-coral px-3 py-2 text-white">
          <Mic className="h-3.5 w-3.5 shrink-0" /> Why do I fall forward when the bus brakes?
        </div>
        <div className="max-w-[92%] rounded-2xl rounded-tl-md bg-secondary px-3 py-2">
          {ANSWER.slice(0, n)}
          {!done && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-coral align-middle" />}
        </div>
        <motion.div initial={false} animate={{ opacity: done ? 1 : 0, y: done ? 0 : 8 }} className="rounded-2xl bg-white p-2">
          <svg viewBox="0 0 220 110" className="h-auto w-full">
            <rect x="10" y="30" width="150" height="56" rx="10" fill="#f4b740" />
            <rect x="22" y="40" width="30" height="20" rx="3" fill="#bfe3ff" />
            <rect x="60" y="40" width="30" height="20" rx="3" fill="#bfe3ff" />
            <rect x="98" y="40" width="30" height="20" rx="3" fill="#bfe3ff" />
            <circle cx="45" cy="92" r="11" fill="#333" />
            <circle cx="125" cy="92" r="11" fill="#333" />
            <g transform="rotate(18 112 72)">
              <circle cx="112" cy="46" r="6" fill="#e9b98f" />
              <path d="M112 52v18" stroke="#2b3f66" strokeWidth="5" strokeLinecap="round" />
            </g>
            <path d="M165 50h40" stroke="#ef6a4e" strokeWidth="4" markerEnd="url(#ar)" />
            <defs>
              <marker id="ar" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto">
                <path d="M0 0l8 4-8 4z" fill="#ef6a4e" />
              </marker>
            </defs>
            <text x="164" y="36" fontSize="12" fontWeight="700" fill="#ef6a4e">inertia</text>
            <text x="14" y="20" fontSize="12" fontWeight="700" fill="#555">Bus brakes!</text>
          </svg>
        </motion.div>
        <div className="flex flex-wrap gap-1.5">
          {['Quiz me on this', 'Make a video'].map((s) => (
            <span key={s} className="rounded-full border bg-card px-2.5 py-1 text-[11px]">
              {s}
            </span>
          ))}
        </div>
      </div>
      <div className="mx-3 mb-4 flex items-center gap-2 rounded-full border bg-background px-3 py-2 text-[11px] text-muted-foreground">
        <Mic className="h-3.5 w-3.5 text-coral" /> Ask Dr. Bruce anything…
      </div>
    </div>
  )
}

function Battle() {
  return (
    <div className="w-56 rounded-3xl border bg-card p-4 shadow-2xl">
      <p className="flex items-center gap-1.5 text-xs font-bold text-coral">
        <span className="h-2 w-2 animate-pulse rounded-full bg-coral" /> Live battle · Q 7/10
      </p>
      {[
        ['Ayesha', 2840, 'bg-coral', 92],
        ['You', 2610, 'bg-gold', 84],
        ['Bilal', 1990, 'bg-ocean', 64],
      ].map(([name, score, c, w], i) => (
        <div key={name as string} className="mt-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="w-3 text-muted-foreground">{i + 1}</span>
            <span className="flex-1 font-semibold">{name}</span>
            <span className="tabular-nums">{score}</span>
          </div>
          <div className="ml-5 mt-1 h-1.5 rounded-full bg-secondary">
            <div className={cn('h-full rounded-full', c as string)} style={{ width: `${w}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Small working previews of the study tools. */
const TOOLS = [
  {
    icon: Layers,
    title: 'Flashcards that remember',
    desc: 'Cards come back just before you would forget them.',
    tint: 'bg-ocean',
    preview: (
      <div className="rounded-2xl bg-card p-4 text-center shadow-lg">
        <p className="font-serif text-2xl">What is inertia?</p>
        <p className="mt-1 text-[11px] text-muted-foreground">tap to flip</p>
        <div className="mt-3 flex justify-center gap-1.5 text-[11px] font-semibold">
          <span className="rounded-full bg-red-500/15 px-2.5 py-1 text-red-400">Again</span>
          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-500">Hard</span>
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-500">Easy</span>
        </div>
      </div>
    ),
  },
  {
    icon: ListChecks,
    title: 'Board-style MCQs',
    desc: 'With explanations. Every wrong answer goes to Mistakes to retry.',
    tint: 'bg-wine',
    preview: (
      <div className="space-y-1.5 rounded-2xl bg-card p-3 text-[12px] shadow-lg">
        <p className="font-semibold">SI unit of force?</p>
        {['Joule', 'Newton', 'Watt'].map((o) => (
          <div key={o} className={cn('flex items-center justify-between rounded-xl border px-2.5 py-1.5', o === 'Newton' && 'border-emerald-500 bg-emerald-500/10')}>
            {o} {o === 'Newton' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
          </div>
        ))}
      </div>
    ),
  },
  {
    icon: Swords,
    title: 'Boss battles',
    desc: 'Right answers hit the chapter boss. Wrong ones hit you.',
    tint: 'bg-plum',
    preview: (
      <div className="rounded-2xl bg-card p-4 shadow-lg">
        <div className="flex items-center justify-between text-[12px] font-bold">
          <span>👾 Chapter Boss</span>
          <span className="text-coral">−20 HP</span>
        </div>
        <div className="mt-2 h-3 rounded-full bg-secondary">
          <motion.div initial={{ width: '85%' }} whileInView={{ width: '45%' }} viewport={{ once: true }} transition={{ duration: 1.2, delay: 0.3 }} className="h-full rounded-full bg-gradient-to-r from-red-500 to-coral" />
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Combo ×3 · 2 lives left</p>
      </div>
    ),
  },
  {
    icon: MapIcon,
    title: 'Mind maps',
    desc: 'The whole chapter as a map. Click any idea to learn it.',
    tint: 'bg-moss',
    preview: (
      <svg viewBox="0 0 220 110" className="h-28 w-full">
        <g stroke="currentColor" strokeOpacity=".35" strokeWidth="2">
          <path d="M110 55L40 22M110 55L40 88M110 55L180 22M110 55L180 88" />
        </g>
        <rect x="70" y="40" width="80" height="30" rx="15" fill="hsl(var(--coral))" />
        <text x="110" y="60" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">Force</text>
        {[
          [40, 22, 'Inertia'],
          [40, 88, 'F = ma'],
          [180, 22, 'Friction'],
          [180, 88, 'Momentum'],
        ].map(([x, y, t]) => (
          <g key={t as string}>
            <rect x={(x as number) - 34} y={(y as number) - 12} width="68" height="24" rx="12" fill="hsl(var(--card))" />
            <text x={x as number} y={(y as number) + 4} textAnchor="middle" fontSize="11" fill="currentColor">
              {t}
            </text>
          </g>
        ))}
      </svg>
    ),
  },
  {
    icon: Headphones,
    title: 'Podcast mode',
    desc: 'Ayesha and Bilal turn your chapter into a fun conversation.',
    tint: 'bg-ocean',
    preview: (
      <div className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-lg">
        <span className="h-9 w-9 shrink-0 rounded-full bg-coral" />
        <div className="flex h-10 flex-1 items-center gap-[3px]">
          {Array.from({ length: 26 }, (_, i) => (
            <motion.span key={i} className="w-1 rounded-full bg-gold" animate={{ height: [6, 8 + ((i * 7) % 26), 6] }} transition={{ repeat: Infinity, duration: 1 + (i % 5) * 0.15, delay: i * 0.04 }} />
          ))}
        </div>
        <span className="h-9 w-9 shrink-0 rounded-full bg-ocean ring-2 ring-card" />
      </div>
    ),
  },
  {
    icon: FlaskConical,
    title: 'Experiment lab',
    desc: 'Virtual experiments for your chapter, with sliders and live graphs.',
    tint: 'bg-wine',
    preview: (
      <div className="rounded-2xl bg-card p-3 shadow-lg">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="w-10 text-muted-foreground">Mass</span>
          <div className="relative h-1.5 flex-1 rounded-full bg-secondary">
            <span className="absolute left-0 top-0 h-full w-3/5 rounded-full bg-coral" />
            <span className="absolute left-[57%] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-coral bg-card" />
          </div>
          <span className="tabular-nums">6 kg</span>
        </div>
        <svg viewBox="0 0 200 60" className="mt-2 h-16 w-full">
          <path d="M5 55H195M5 55V5" stroke="currentColor" strokeOpacity=".3" />
          <path d="M5 55Q60 50 100 30T195 8" fill="none" stroke="hsl(var(--gold))" strokeWidth="3" />
        </svg>
      </div>
    ),
  },
]

const MORE_TOOLS = [
  [FileText, 'Explanations with page numbers'],
  [Camera, 'Picture storyboards'],
  [BookOpenCheck, 'One-page summaries'],
  [NotebookPen, 'Guess papers'],
  [PenLine, 'Handwriting marking'],
  [Mic, 'Voice quiz'],
  [MessageCircle, 'Explain it back'],
  [Trophy, 'XP, levels & streaks'],
] as const

const STEPS = [
  { n: 1, icon: Upload, title: 'Drop in a chapter', desc: 'A PDF, photos of your book pages, or typed notes. Urdu works too.' },
  { n: 2, icon: Sparkles, title: 'Learn it your way', desc: 'Explanations, pictures, flashcards, podcasts and a teacher to ask anything.' },
  { n: 3, icon: Swords, title: 'Duel your friends', desc: 'Live quiz battles, a shared leaderboard and video calls to study together.' },
]

export default function Landing() {
  const nav = useNavigate()
  const { user, enabled } = useAuth()
  const [signingIn, setSigningIn] = useState(false)
  const login = async () => {
    if (user) return nav('/app')
    setSigningIn(true)
    try {
      await signInWithGoogle()
      nav('/app')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSigningIn(false)
    }
  }
  const demo = async () => {
    if (await tryLoadDemo()) nav(`/doc/${DEMO_ID}`)
  }
  const MainCta = ({ className }: { className?: string }) =>
    enabled && !user ? (
      <Button size="xl" variant="coral" onClick={login} disabled={signingIn} className={className}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white">
          <GoogleIcon />
        </span>
        {signingIn ? 'Signing in…' : 'Continue with Google'}
      </Button>
    ) : (
      <Button size="xl" variant="coral" asChild className={className}>
        <Link to="/app">
          {user ? 'Go to my dashboard' : 'Start studying free'} <ArrowRight />
        </Link>
      </Button>
    )

  return (
    <div className="min-h-screen overflow-x-hidden">
      {/* header */}
      <header className="sticky top-0 z-30 border-b border-transparent bg-background/80 backdrop-blur-lg">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 md:px-10">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground lg:flex">
            <a href="#how" className="hover:text-foreground">How it works</a>
            <a href="#teachers" className="hover:text-foreground">Teachers</a>
            <a href="#tools" className="hover:text-foreground">Tools</a>
            <a href="#together" className="hover:text-foreground">Study together</a>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" className="hidden sm:inline-flex" onClick={demo}>
              Try demo
            </Button>
            {user ? (
              <Button asChild>
                <Link to="/app">
                  {user.photoURL && <img src={user.photoURL} referrerPolicy="no-referrer" alt="" className="h-6 w-6 rounded-full" />}
                  Hi {shortName(displayName(user))} · Open app <ArrowRight />
                </Link>
              </Button>
            ) : enabled ? (
              <Button onClick={login} disabled={signingIn}>
                <GoogleIcon /> Log in
              </Button>
            ) : (
              <Button asChild>
                <Link to="/app">
                  Open app <ArrowRight />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* hero */}
      <section className="relative">
        <div className="pointer-events-none absolute -top-40 right-[-10%] h-[520px] w-[520px] rounded-full bg-coral/20 blur-[120px]" aria-hidden />
        <div className="pointer-events-none absolute left-[-10%] top-60 h-[380px] w-[380px] rounded-full bg-gold/10 blur-[110px]" aria-hidden />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-10 md:px-10 lg:grid-cols-[1.1fr_1fr] lg:pb-24 lg:pt-16">
          <div>
            <motion.span initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="chip-gold">
              <Sparkles className="h-3.5 w-3.5" /> AI study buddy for Matric, FSc & O-Levels
            </motion.span>
            <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="mt-6 text-6xl leading-[0.92] sm:text-7xl xl:text-8xl">
              Study smarter.
              <br />
              <em className="text-coral">Duel</em> your friends.
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="mt-6 max-w-xl text-lg text-muted-foreground">
              Drop in any chapter and StudyDuel turns it into simple explanations, quizzes and games, with an AI teacher who answers by voice, draws
              diagrams and makes short videos. In English, Urdu or Roman Urdu.
            </motion.p>
            {enabled && !user && <InAppBrowserNotice className="mt-6 max-w-xl" />}
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="mt-8 flex flex-wrap gap-3">
              <MainCta />
              <Button size="xl" variant="secondary" onClick={demo}>
                <FlaskConical /> Load demo chapter
              </Button>
            </motion.div>
            {enabled && !user && (
              <p className="mt-3 text-sm text-muted-foreground">
                or{' '}
                <Link to="/app" className="text-foreground underline underline-offset-4 hover:text-coral">
                  continue as a guest
                </Link>
                . Sign in later to join groups and battles.
              </p>
            )}
            <div className="mt-8 flex items-center gap-3">
              <div className="flex -space-x-3">
                {TEACHERS.slice(0, 5).map((t) => (
                  <span key={t.id} className="overflow-hidden rounded-full ring-4 ring-background" style={{ background: t.bg }}>
                    <TeacherFace teacher={t} size={40} />
                  </span>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                <b className="text-foreground">9 teachers</b>, each with their own voice
              </p>
            </div>
          </div>

          <div className="relative mx-auto flex w-full max-w-[540px] justify-center lg:justify-end">
            <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
              <PhoneMock />
            </motion.div>
            <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 }} className="absolute -left-2 bottom-10 hidden rotate-[-4deg] sm:block lg:-left-6">
              <Battle />
            </motion.div>
            <motion.span animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 3 }} className="chip-gold absolute -top-3 right-2 z-10 hidden text-sm shadow-lg sm:inline-flex">
              ⚡ +50 XP
            </motion.span>
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="absolute left-4 top-16 hidden rounded-full border bg-card px-3 py-1.5 text-xs font-semibold shadow-lg sm:inline-flex lg:left-0">
              📄 From page 3 of your book
            </motion.span>
          </div>
        </div>
      </section>

      {/* numbers */}
      <section className="border-y bg-card/40">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-5 py-8 sm:grid-cols-3 md:px-10 lg:grid-cols-5">
          {STATS.map(([n, l]) => (
            <div key={l}>
              <p className="font-serif text-5xl leading-none text-coral">{n}</p>
              <p className="mt-1 text-sm text-muted-foreground">{l}</p>
            </div>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 md:px-10">
        <h2 className="text-5xl md:text-6xl">From your book to top marks</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="surface relative overflow-hidden p-6">
              <span className="absolute -right-2 -top-6 font-serif text-[9rem] leading-none text-coral/10">{s.n}</span>
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-coral text-white">
                <s.icon className="h-6 w-6" />
              </span>
              <h3 className="mt-5 font-sans text-xl font-bold">{s.title}</h3>
              <p className="mt-1 text-muted-foreground">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* teachers */}
      <section id="teachers" className="scroll-mt-24 bg-card/40 py-20">
        <div className="mx-auto max-w-7xl px-5 md:px-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-5xl md:text-6xl">Pick your teacher</h2>
              <p className="mt-2 max-w-xl text-muted-foreground">Superhero-style tutors with their own face, voice and personality. Switch any time; the teaching is always real.</p>
            </div>
            <p className="text-sm text-muted-foreground">Swipe to meet them all →</p>
          </div>
        </div>
        <div className="no-scrollbar mt-8 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-2 md:scroll-px-10 md:px-10 xl:scroll-px-[max(2.5rem,calc((100vw_-_80rem)/2_+_2.5rem))] xl:px-[max(2.5rem,calc((100vw_-_80rem)/2_+_2.5rem))]">
          {TEACHERS.map((t) => (
            <div key={t.id} className="surface w-52 shrink-0 snap-start p-3">
              <div className="flex h-40 items-end justify-center overflow-hidden rounded-[1.25rem]" style={{ background: t.bg }}>
                <TeacherFace teacher={t} size={150} className="rounded-none" />
              </div>
              <span className={cn('mt-3 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide', TIER_STYLE[t.tier])}>
                {TIER_LABEL[t.tier]} · Lv {t.lv}
              </span>
              <p className="mt-1.5 font-bold leading-tight">{t.name}</p>
              {t.nick && <p className="text-xs text-coral">“{t.nick}”</p>}
              <p className="text-xs text-muted-foreground">{t.subject}</p>
            </div>
          ))}
        </div>
      </section>

      {/* tools */}
      <section id="tools" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-20 md:px-10">
        <h2 className="text-5xl md:text-6xl">Everything you need to ace the exam</h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">Every tool is made from your chapter only, then saved on your phone, so it opens instantly next time and works offline.</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((t, i) => (
            <motion.div
              key={t.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ delay: (i % 3) * 0.06 }}
              className={cn('flex flex-col overflow-hidden rounded-3xl border p-5', t.tint)}
            >
              <div className="flex min-h-36 items-center">
                <div className="w-full">{t.preview}</div>
              </div>
              <div className="mt-5 flex items-center gap-2">
                <t.icon className="h-5 w-5 shrink-0" />
                <h3 className="font-sans text-lg font-bold">{t.title}</h3>
              </div>
              <p className="mt-1 text-sm text-foreground/65">{t.desc}</p>
            </motion.div>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          {MORE_TOOLS.map(([Icon, label]) => (
            <span key={label} className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm">
              <Icon className="h-4 w-4 text-coral" /> {label}
            </span>
          ))}
        </div>
      </section>

      {/* together */}
      <section id="together" className="scroll-mt-24 px-5 pb-20 md:px-10">
        <div className="surface mx-auto grid max-w-7xl items-center gap-10 p-6 md:p-12 lg:grid-cols-[1fr_1.05fr]">
          <div>
            <h2 className="text-5xl md:text-6xl">Study together, even when apart</h2>
            <ul className="mt-6 space-y-4">
              {[
                [Users, 'Groups of up to 10', 'Join with a 6-digit code. Share chapters, post doubts the AI answers first, run a shared focus timer.'],
                [Trophy, 'Live quiz battles', 'Kahoot-style: same question, everyone at once. Fastest right answer wins.'],
                [Video, 'Zoom-style video calls', 'Up to 8 people with screen sharing, chat, reactions and raise hand. Shrink the call and keep studying.'],
              ].map(([Icon, title, desc]) => {
                const I = Icon as typeof Users
                return (
                  <li key={title as string} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-coral-soft text-coral">
                      <I className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-bold">{title as string}</p>
                      <p className="text-sm text-muted-foreground">{desc as string}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
          {/* mock call */}
          <div className="overflow-hidden rounded-3xl bg-zinc-950 p-3 text-white shadow-2xl" aria-hidden>
            <div className="flex items-center gap-2 px-1 pb-3 text-xs">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> <b>Physics squad</b> <span className="text-zinc-400">12:48</span>
              <span className="ml-auto text-zinc-400">4/8</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['Ayesha', 'from-rose-500 to-orange-400', '🎉', false],
                ['Bilal', 'from-sky-600 to-indigo-500', '', true],
                ['Sara', 'from-emerald-600 to-teal-500', '', false],
                ['You', 'from-amber-500 to-yellow-400', '', false],
              ].map(([n, g, r, hand]) => (
                <div key={n as string} className={cn('relative flex aspect-video items-center justify-center rounded-2xl bg-gradient-to-br', g as string, n === 'Ayesha' && 'ring-[3px] ring-emerald-400')}>
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/25 text-xl font-bold">{(n as string)[0]}</span>
                  <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px]">{n as string}</span>
                  {r && <span className="absolute bottom-6 right-3 text-2xl">{r as string}</span>}
                  {hand && <span className="absolute right-1.5 top-1.5 rounded-full bg-amber-400 px-1.5 text-xs">✋</span>}
                </div>
              ))}
            </div>
            <div className="mt-3 flex justify-center gap-2">
              {[Mic, Video, MonitorUp, MessageCircle, Hand].map((I, i) => (
                <span key={i} className={cn('flex h-9 w-9 items-center justify-center rounded-xl', i === 1 ? 'bg-emerald-600' : 'bg-zinc-800')}>
                  <I className="h-4 w-4" />
                </span>
              ))}
              <span className="flex h-9 items-center rounded-xl bg-red-500 px-3 text-xs font-bold">Leave</span>
            </div>
          </div>
        </div>
      </section>

      {/* closing call to action */}
      <section className="px-5 pb-20 md:px-10">
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[2rem] bg-coral px-6 py-14 text-center text-white md:py-20">
          <div className="pointer-events-none absolute -left-10 -top-10 h-48 w-48 rounded-full bg-white/10" aria-hidden />
          <div className="pointer-events-none absolute -bottom-16 right-10 h-64 w-64 rounded-full bg-black/10" aria-hidden />
          <h2 className="relative text-5xl md:text-7xl">Your next chapter, sorted tonight.</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-white/85">Free to start. Upload one chapter and see it turn into lessons, quizzes and a teacher who answers back.</p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <MainCta className="bg-white text-coral hover:bg-white/90" />
            <Button size="xl" variant="secondary" onClick={demo} className="bg-black/20 text-white hover:bg-black/30">
              <FlaskConical /> Try the demo
            </Button>
          </div>
        </div>
      </section>

      <footer className="border-t">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground md:px-10">
          <Logo />
          <div className="flex flex-wrap gap-5">
            <Link to="/app" className="hover:text-foreground">Open app</Link>
            <Link to="/teacher" className="hover:text-foreground">Teachers</Link>
            <Link to="/groups" className="hover:text-foreground">Groups</Link>
            <Link to="/calls" className="hover:text-foreground">Calls</Link>
          </div>
          <p>Made with pani 💧 for students</p>
        </div>
      </footer>
    </div>
  )
}

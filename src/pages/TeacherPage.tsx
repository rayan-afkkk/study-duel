import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, GraduationCap, Repeat2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/lib/db'
import { setSettings, useSettings } from '@/lib/settings'
import { getTeacher, levelText, TEACHERS, TIER_LABEL, type Teacher, type Tier } from '@/lib/teachers'
import { TeacherFace } from '@/components/TeacherFace'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ChatBot } from '@/features/chat/ChatBot'
import { cn } from '@/lib/utils'

const TIER_STYLE: Record<Tier, string> = {
  rookie: 'bg-zinc-600 text-white',
  pro: 'bg-emerald-700 text-white',
  expert: 'bg-violet-600 text-white',
  legend: 'bg-gradient-to-r from-amber-400 to-orange-500 text-black',
  goat: 'bg-gradient-to-r from-yellow-300 via-amber-400 to-yellow-500 text-black shadow-[0_0_18px_rgba(245,197,66,.55)]',
}
const TIER_RANGE: Record<Tier, string> = { rookie: '1–3', pro: '4–6', expert: '7–8', legend: '9–10', goat: '∞' }
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'computer', label: 'Computer' },
  { id: 'maths', label: 'Maths' },
  { id: 'english', label: 'English' },
]

export function LevelBadge({ t, className }: { t: Teacher; className?: string }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide', TIER_STYLE[t.tier], className)}>{levelText(t)}</span>
}

function Bars({ label, n }: { label: string; n: number }) {
  return (
    <>
      <span>{label}</span>
      <span className="flex gap-1" aria-label={`${label} ${n} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <i key={i} className={cn('h-1.5 w-4 rounded-full', i <= n ? 'bg-gold' : 'bg-secondary')} />
        ))}
      </span>
    </>
  )
}

function Stats({ t }: { t: Teacher }) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <Bars label="Patience" n={t.st[0]} />
      <Bars label="Fun" n={t.st[1]} />
      <Bars label="Strict" n={t.st[2]} />
    </div>
  )
}

function TeacherCard({ t, chosen, onChoose }: { t: Teacher; chosen: boolean; onChoose: () => void }) {
  return (
    <div className={cn('surface relative flex flex-col p-3', chosen && 'border-coral ring-2 ring-coral/40')} data-teacher={t.id}>
      <div className="flex h-36 items-end justify-center overflow-hidden rounded-[1.25rem]" style={{ background: t.bg }}>
        <TeacherFace teacher={t} size={140} className="rounded-none" />
      </div>
      <LevelBadge t={t} className="absolute left-5 top-5" />
      <p className="mt-3 font-bold leading-tight">
        {t.name}
        {t.nick && <span className="ml-1.5 text-xs font-medium text-muted-foreground">“{t.nick}”</span>}
      </p>
      <p className="text-xs text-muted-foreground">{t.subject}</p>
      <p className="mt-2 flex-1 text-xs leading-relaxed text-foreground/80">
        <GraduationCap className="mr-1 inline h-3.5 w-3.5 text-gold" />
        {t.qual}
      </p>
      <div className="mt-3">
        <Stats t={t} />
      </div>
      <Button size="sm" variant={chosen ? 'coral' : 'secondary'} className="mt-3 w-full" onClick={onChoose} disabled={chosen}>
        {chosen ? (
          <>
            <Check /> Your teacher
          </>
        ) : (
          'Choose'
        )}
      </Button>
    </div>
  )
}

/** Teacher tab: chat with your chosen AI teacher (full page) and pick from the hero teachers. */
export default function TeacherPage() {
  const s = useSettings()
  const teacher = getTeacher(s.teacher)
  const docs = useLiveQuery(() => db.documents.orderBy('createdAt').reverse().toArray(), [])
  const [chapter, setChapter] = useState<string>('general')
  const [filter, setFilter] = useState('all')
  const shown = useMemo(() => TEACHERS.filter((t) => filter === 'all' || t.tags.includes(filter) || t.tags.includes('all')), [filter])

  const choose = (t: Teacher) => {
    setSettings({ teacher: t.id })
    toast.success(`${t.name} is now your teacher!`, { description: 'They will answer you in chat everywhere in the app.' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div>
      {/* slim bar: who you're talking to, which chapter, change teacher */}
      <div className="surface mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" data-current-teacher>
        <p className="min-w-0 text-sm text-muted-foreground">
          Your teacher: <b className="text-foreground">{teacher.name}</b>
          {teacher.nick && <span className="ml-1.5 text-xs text-muted-foreground">“{teacher.nick}”</span>}
          <LevelBadge t={teacher} className="ml-2 align-middle text-[10px]" />
        </p>
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          <Select value={chapter} onValueChange={setChapter}>
            <SelectTrigger aria-label="Chapter to talk about" className="h-9 min-w-0 flex-1 sm:w-60 sm:flex-none">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="general">Any subject (general chat)</SelectItem>
              {(docs ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="secondary" size="sm" className="shrink-0" onClick={() => document.getElementById('choose-teacher')?.scrollIntoView({ behavior: 'smooth' })}>
            <Repeat2 /> Change
          </Button>
        </div>
      </div>

      {/* full chat */}
      <div className="h-[calc(100dvh-260px)] min-h-[480px] lg:h-[calc(100dvh-150px)]" key={`${teacher.id}-${chapter}`}>
        <ChatBot page chapterId={chapter === 'general' ? undefined : chapter} />
      </div>

      {/* picker */}
      <section id="choose-teacher" className="mt-12 scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-4xl md:text-5xl">Choose your teacher</h2>
            <p className="mt-1 text-sm text-muted-foreground">Our school’s own teachers, as AI tutors. Your teacher answers you in chat everywhere in the app. Switch any time.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['legend', 'goat'] as Tier[]).map((tier) => (
              <span key={tier} className={cn('rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase', TIER_STYLE[tier])}>
                {tier === 'goat' ? TIER_LABEL.goat : `${TIER_LABEL[tier]} ${TIER_RANGE[tier]}`}
              </span>
            ))}
          </div>
        </div>
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={cn('shrink-0 rounded-full border px-4 py-1.5 text-sm transition', filter === f.id ? 'border-foreground bg-foreground font-semibold text-background' : 'bg-card text-muted-foreground hover:text-foreground')}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((t) => (
            <TeacherCard key={t.id} t={t} chosen={t.id === teacher.id} onChoose={() => choose(t)} />
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">These are friendly AI versions of our own school teachers, made by students for fun. The real teachers are even better; the teaching is real.</p>
      </section>
    </div>
  )
}

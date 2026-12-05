import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, GraduationCap, Repeat2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/lib/db'
import { setSettings, useSettings } from '@/lib/settings'
import { getTeacher, TEACHERS, TIER_LABEL, type Teacher, type Tier } from '@/lib/teachers'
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
}
const TIER_RANGE: Record<Tier, string> = { rookie: '1–3', pro: '4–6', expert: '7–8', legend: '9–10' }
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'science', label: 'Science' },
  { id: 'maths', label: 'Maths' },
  { id: 'english', label: 'English' },
  { id: 'history', label: 'History' },
  { id: 'computer', label: 'Computer' },
]

export function LevelBadge({ t, className }: { t: Teacher; className?: string }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide', TIER_STYLE[t.tier], className)}>{TIER_LABEL[t.tier]} · Lv {t.lv}</span>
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
      <p className="mt-3 font-bold leading-tight">{t.name}</p>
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
      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* your teacher */}
        <div className="surface h-fit p-4 lg:sticky lg:top-6" data-current-teacher>
          <div className="flex gap-4 lg:block">
            <div className="relative flex h-28 w-28 shrink-0 items-end justify-center overflow-hidden rounded-[1.25rem] lg:h-56 lg:w-full" style={{ background: teacher.bg }}>
              <TeacherFace teacher={teacher} size={220} className="hidden rounded-none lg:block" />
              <TeacherFace teacher={teacher} size={110} className="rounded-none lg:hidden" />
            </div>
            <div className="min-w-0 lg:mt-3">
              <LevelBadge t={teacher} />
              <h1 className="mt-2 text-3xl leading-none lg:text-4xl">{teacher.name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">{teacher.subject}</p>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-foreground/85">
            <GraduationCap className="mr-1 inline h-4 w-4 text-gold" />
            {teacher.qual}
          </p>
          <div className="mt-3">
            <Stats t={teacher} />
          </div>
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Helping with</p>
            <Select value={chapter} onValueChange={setChapter}>
              <SelectTrigger aria-label="Chapter to talk about">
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
          </div>
          <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => document.getElementById('choose-teacher')?.scrollIntoView({ behavior: 'smooth' })}>
            <Repeat2 /> Change teacher
          </Button>
        </div>

        {/* full chat */}
        <div className="h-[calc(100dvh-210px)] min-h-[520px] lg:h-[calc(100dvh-80px)]" key={`${teacher.id}-${chapter}`}>
          <ChatBot page chapterId={chapter === 'general' ? undefined : chapter} />
        </div>
      </div>

      {/* picker */}
      <section id="choose-teacher" className="mt-12 scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-4xl md:text-5xl">Choose your teacher</h2>
            <p className="mt-1 text-sm text-muted-foreground">Your teacher answers you in chat everywhere in the app. Switch any time.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['rookie', 'pro', 'expert', 'legend'] as Tier[]).map((tier) => (
              <span key={tier} className={cn('rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase', TIER_STYLE[tier])}>
                {TIER_LABEL[tier]} {TIER_RANGE[tier]}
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
        <p className="mt-4 text-xs text-muted-foreground">These teachers are original StudyDuel characters made for fun. Their qualifications are jokes; the teaching is real.</p>
      </section>
    </div>
  )
}

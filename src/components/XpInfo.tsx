import { Zap } from 'lucide-react'
import type { Stats } from '@/lib/progress'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog'
import { cn } from '@/lib/utils'

const EARN: [string, string][] = [
  ['MCQ test', '+10 per correct answer, +10 for finishing'],
  ['Flashcard reviewed', '+2'],
  ['Boss battle', '+60 for a win, +15 for trying'],
  ['Explain it back', '+10, plus up to +20 for a good score'],
  ['Handwriting graded', '+15'],
  ['Voice quiz', '+8 per correct answer, +10 for finishing'],
  ['Focus session finished', '+25'],
  ['Live battle', '+100 for a win, +30 for playing'],
  ['Study plan day completed', '+15'],
  ['Mistakes revised', '+5 per mastered question'],
  ['Chapter added', '+5'],
]

/** XP chip that explains itself: what XP is for and how to earn it. */
export function XpChip({ stats, short = false, className }: { stats: Stats; short?: boolean; className?: string }) {
  const next = stats.level ** 2 * 50
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button className={cn('chip-gold transition hover:brightness-110', className)} aria-label={`${stats.totalXp} XP — what is XP?`} data-xp-chip>
          <Zap className="h-3 w-3" /> {stats.totalXp}
          {!short && ' XP'}
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>What is XP?</DialogTitle>
          <DialogDescription>
            XP (experience points) shows how much you have studied. You only earn it by doing real practice, never just by opening the app.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-secondary/60 p-3">
            <p className="text-xl font-bold">{stats.totalXp}</p>
            <p className="text-[11px] text-muted-foreground">Total XP</p>
          </div>
          <div className="rounded-2xl bg-secondary/60 p-3">
            <p className="text-xl font-bold">{stats.level}</p>
            <p className="text-[11px] text-muted-foreground">Level ({next - stats.totalXp} XP to level {stats.level + 1})</p>
          </div>
          <div className="rounded-2xl bg-secondary/60 p-3">
            <p className="text-xl font-bold">{stats.weeklyXp}</p>
            <p className="text-[11px] text-muted-foreground">This week</p>
          </div>
        </div>
        <ul className="space-y-1.5 text-sm">
          <li><span className="font-semibold">Levels:</span> more XP raises your level.</li>
          <li><span className="font-semibold">Group leaderboard:</span> your XP this week ranks you against your friends (resets every Monday).</li>
          <li><span className="font-semibold">Badges:</span> some badges unlock with XP, like Scholar at level 5.</li>
        </ul>
        <div>
          <p className="section-label mb-2">How to earn XP</p>
          <div className="divide-y rounded-2xl border text-sm">
            {EARN.map(([what, xp]) => (
              <div key={what} className="flex justify-between gap-3 px-3 py-2">
                <span>{what}</span>
                <span className="text-right text-muted-foreground">{xp}</span>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

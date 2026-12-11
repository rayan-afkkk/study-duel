import { Brain, Gauge, Languages, Target } from 'lucide-react'
import { Segmented } from './ui/segmented'
import { toast } from 'sonner'
import type { Language } from '@shared/schemas'
import { setSettings, useSettings } from '@/lib/settings'

const LANG_NAME: Record<Language, string> = { en: 'English', ur: 'Urdu (اردو)', roman: 'Roman Urdu' }

/** Switching language re-makes the study material, so say clearly what changes and that it takes a moment. */
function changeLanguage(language: Language) {
  setSettings({ language })
  toast.success(`Study language: ${LANG_NAME[language]}`, {
    description:
      'Explanations, summaries, quizzes, the podcast and your AI teacher now use this language (menus stay in English). The first time, each tab takes a moment to make its new version.',
    duration: 7000,
  })
}

/** Language / difficulty / SLO-vs-concept controls (feature 8 + 13). */
export function StudySettings({ compact = false, stacked = false }: { compact?: boolean; stacked?: boolean }) {
  const s = useSettings()
  return (
    <div className={compact ? (stacked ? 'grid gap-3' : 'grid gap-3 md:grid-cols-3') : 'space-y-6'}>
      <div>
        {!compact && <p className="section-label mb-1 flex items-center gap-2"><Languages className="h-3.5 w-3.5" /> Study language</p>}
        {!compact && <p className="mb-3 text-xs text-muted-foreground">The language of your explanations, quizzes, podcast and AI teacher.</p>}
        <Segmented
          size="sm"
          value={s.language}
          onChange={(language) => language !== s.language && changeLanguage(language)}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ur', label: 'اردو' },
            { value: 'roman', label: 'Roman Urdu' },
          ]}
        />
      </div>
      <div>
        {!compact && <p className="section-label mb-3 flex items-center gap-2"><Gauge className="h-3.5 w-3.5" /> Difficulty</p>}
        <Segmented
          size="sm"
          value={s.difficulty}
          onChange={(difficulty) => setSettings({ difficulty })}
          options={[
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
          ]}
        />
      </div>
      <div>
        {!compact && <p className="section-label mb-3 flex items-center gap-2"><Target className="h-3.5 w-3.5" /> Mode</p>}
        <Segmented
          size="sm"
          value={s.mode}
          onChange={(mode) => setSettings({ mode })}
          options={[
            { value: 'concept', label: 'Concept', icon: <Brain /> },
            { value: 'slo', label: 'SLO-based', icon: <Target /> },
          ]}
        />
      </div>
    </div>
  )
}

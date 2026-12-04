import { Check } from 'lucide-react'
import { PALETTES, type Palette, type ThemeVars } from '@/lib/themes'
import { setSettings, useSettings } from '@/lib/settings'
import { cn } from '@/lib/utils'

const c = (v: ThemeVars, k: string) => `hsl(${v[k]})`

/** A tiny drawing of the app in this palette: sidebar, a card with a gauge, a chapter tile, buttons and an XP chip. */
function Mini({ v }: { v: ThemeVars }) {
  return (
    <div className="flex h-24 overflow-hidden rounded-xl" style={{ background: c(v, 'background') }} aria-hidden>
      <div className="w-[22%] space-y-1.5 p-2" style={{ borderRight: `1px solid ${c(v, 'border')}` }}>
        <div className="h-2.5 w-2.5 rounded-[4px]" style={{ background: c(v, 'coral') }} />
        <div className="h-1.5 w-full rounded-full" style={{ background: c(v, 'secondary') }} />
        <div className="h-1.5 w-3/4 rounded-full" style={{ background: c(v, 'muted') }} />
        <div className="h-1.5 w-2/3 rounded-full" style={{ background: c(v, 'muted') }} />
      </div>
      <div className="flex-1 space-y-1.5 p-2">
        <div className="flex items-center justify-between">
          <div className="h-2 w-1/3 rounded-full" style={{ background: c(v, 'foreground'), opacity: 0.85 }} />
          <div className="h-3 w-8 rounded-full" style={{ background: c(v, 'coral') }} />
        </div>
        <div className="flex gap-1.5">
          <div className="flex h-9 flex-1 items-end justify-center rounded-lg pb-1" style={{ background: c(v, 'card'), border: `1px solid ${c(v, 'border')}` }}>
            <div className="h-4 w-8 rounded-t-full border-[3px] border-b-0" style={{ borderColor: c(v, 'success') }} />
          </div>
          <div className="h-9 flex-1 rounded-lg" style={{ background: c(v, 'ocean') }} />
        </div>
        <div className="flex items-center gap-1.5">
          <div className="h-3 w-10 rounded-full" style={{ background: c(v, 'gold-soft') }}>
            <div className="ml-1 mt-[3px] h-1.5 w-6 rounded-full" style={{ background: c(v, 'gold') }} />
          </div>
          <div className="h-3 w-7 rounded-full" style={{ background: c(v, 'coral-soft') }} />
          <div className="h-3 w-6 rounded-full" style={{ background: c(v, 'primary') }} />
        </div>
      </div>
    </div>
  )
}

function Card({ p, active, dark }: { p: Palette; active: boolean; dark: boolean }) {
  const v = dark ? p.dark : p.light
  return (
    <button
      onClick={() => setSettings({ palette: p.id })}
      aria-pressed={active}
      data-palette={p.id}
      className={cn(
        'group relative rounded-2xl border bg-card p-2.5 text-left transition hover:-translate-y-0.5 hover:shadow-lg',
        active ? 'border-coral ring-2 ring-coral/40' : 'hover:border-foreground/30',
      )}
    >
      <Mini v={v} />
      <div className="mt-2 flex items-center gap-2 px-0.5">
        <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight">{p.name}</span>
        {active && (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-coral text-white">
            <Check className="h-3 w-3" />
          </span>
        )}
      </div>
    </button>
  )
}

/** Colour theme gallery: tap one and the whole app changes straight away (a live preview), tap another to compare. */
export function ThemePicker() {
  const s = useSettings()
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  const current = PALETTES.find((p) => p.id === s.palette) ?? PALETTES[0]
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {PALETTES.map((p) => (
          <Card key={p.id} p={p} active={p.id === current.id} dark={dark} />
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{current.name}:</span> {current.blurb} Tap any theme to try it on the whole app; every theme has a light and a dark version.
      </p>
    </div>
  )
}

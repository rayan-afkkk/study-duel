/** Tiny persisted settings store (theme, study language, difficulty, mode). */
import { useSyncExternalStore } from 'react'
import type { Difficulty, Language, StudyMode } from '@shared/schemas'
import { DEFAULT_PALETTE, getPalette, paletteCss } from './themes'

export type ThemePref = 'system' | 'light' | 'dark'

export interface Settings {
  theme: ThemePref
  language: Language
  difficulty: Difficulty
  mode: StudyMode
  speechRate: number
  localName: string
  /** colour theme id (see lib/themes.ts) */
  palette: string
  /** chosen chat teacher (see lib/teachers.ts) */
  teacher: string
}

const DEFAULTS: Settings = {
  theme: 'dark',
  language: 'en',
  difficulty: 'medium',
  mode: 'concept',
  speechRate: 1,
  localName: 'Student',
  palette: DEFAULT_PALETTE,
  teacher: 'usama',
}

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem('sd-settings') || '{}')
    const theme = (localStorage.getItem('sd-theme') as ThemePref) || DEFAULTS.theme
    return { ...DEFAULTS, ...raw, theme }
  } catch {
    return DEFAULTS
  }
}

let state = load()
const listeners = new Set<() => void>()

/** Swap every colour variable for the chosen palette (and remember the CSS so the next visit paints it at once). */
export function applyPalette(id: string) {
  const p = getPalette(id)
  const css = p.id === DEFAULT_PALETTE ? '' : paletteCss(p)
  let tag = document.getElementById('sd-palette') as HTMLStyleElement | null
  if (!tag) {
    tag = document.createElement('style')
    tag.id = 'sd-palette'
    document.head.appendChild(tag)
  }
  tag.textContent = css
  try {
    localStorage.setItem('sd-palette-css', css)
  } catch {
    /* storage blocked */
  }
  updateThemeColor()
}

function updateThemeColor() {
  // browser / phone status bar takes the page background colour
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', `hsl(${bg.replace(/ /g, ', ')})`)
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  updateThemeColor()
}

export function setSettings(patch: Partial<Settings>) {
  state = { ...state, ...patch }
  try {
    const { theme, ...rest } = state
    localStorage.setItem('sd-settings', JSON.stringify(rest))
    localStorage.setItem('sd-theme', theme)
  } catch {
    /* storage unavailable */
  }
  if (patch.theme) applyTheme(patch.theme)
  if (patch.palette) applyPalette(patch.palette)
  listeners.forEach((l) => l())
}

export const getSettings = () => state

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

if (typeof window !== 'undefined') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.theme === 'system') applyTheme('system')
  })
}

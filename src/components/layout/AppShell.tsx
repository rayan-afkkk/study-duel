import { NavLink, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { BookX, CalendarDays, GraduationCap, Home, Video, Moon, PanelLeftClose, PanelLeftOpen, Sun, Swords, User, Users } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cn, isTypingTarget } from '@/lib/utils'
import { setSettings, useSettings } from '@/lib/settings'
import { useStats } from '@/hooks/useStats'
import { useAuth, displayName } from '@/lib/firebase'
import { ChatBot } from '@/features/chat/ChatBot'
import { XpChip } from '@/components/XpInfo'

const NAV = [
  { to: '/app', label: 'Home', icon: Home },
  { to: '/plan', label: 'Plan', icon: CalendarDays },
  { to: '/mistakes', label: 'Mistakes', icon: BookX },
  { to: '/groups', label: 'Groups', icon: Users },
  { to: '/calls', label: 'Calls', icon: Video },
  { to: '/teacher', label: 'Teacher', icon: GraduationCap },
  { to: '/profile', label: 'Account', icon: User },
]

export function Logo({ className }: { className?: string }) {
  return (
    <Link to="/app" className={cn('flex items-center gap-2.5', className)}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-coral text-white shadow-lg shadow-coral/30">
        <Swords className="h-5 w-5" />
      </span>
      <span className="font-serif text-3xl leading-none">StudyDuel</span>
    </Link>
  )
}

const SIDEBAR_KEY = 'studyduel:sidebarHidden'
const readHidden = () => {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

/** Laptop sidebar can be hidden (button or Ctrl/⌘+B); the choice is remembered. */
function useSidebar() {
  const [hidden, setHidden] = useState(readHidden)
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, hidden ? '1' : '0')
    } catch {
      /* storage blocked: still works for this visit */
    }
  }, [hidden])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b' && !isTypingTarget(e.target)) {
        e.preventDefault()
        setHidden((h) => !h)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return { hidden, toggle: () => setHidden((h) => !h) }
}

export function AppShell({ children }: { children: ReactNode }) {
  const sidebar = useSidebar()
  const stats = useStats()
  const { theme } = useSettings()
  const { user } = useAuth()
  const isDark = document.documentElement.classList.contains('dark')
  return (
    <div className="min-h-screen">
      {/* Desktop sidebar (laptop-first) */}
      <aside
        aria-hidden={sidebar.hidden}
        inert={sidebar.hidden}
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col border-r bg-background px-5 py-7 transition-transform duration-300 ease-out lg:flex',
          sidebar.hidden && '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <Logo />
          <button
            onClick={sidebar.toggle}
            className="rounded-xl p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            aria-label="Hide sidebar"
            title="Hide sidebar (Ctrl+B)"
          >
            <PanelLeftClose className="h-5 w-5" />
          </button>
        </div>
        <nav className="mt-10 flex flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-medium transition-colors',
                  isActive ? 'text-foreground' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-0 rounded-2xl bg-secondary animate-in fade-in-0 duration-200" />}
                  <Icon className="relative h-5 w-5" strokeWidth={isActive ? 2.4 : 1.8} />
                  <span className="relative">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto space-y-4">
          {stats && (
            <div className="surface p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Level {stats.level}</span>
                <XpChip stats={stats} />
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${stats.levelProgress * 100}%` }} />
              </div>
              <p className="mt-3 text-xs text-muted-foreground">{stats.streak > 0 ? `🔥 ${stats.streak}-day streak` : 'Study today to start a streak'}</p>
            </div>
          )}
          <div className="flex items-center justify-between">
            <Link to="/profile" className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
              {user?.photoURL ? (
                <img src={user.photoURL} className="h-8 w-8 rounded-full" alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary">
                  <User className="h-4 w-4" />
                </span>
              )}
              <span className="truncate">{user ? displayName(user) : 'Guest'}</span>
            </Link>
            <button
              onClick={() => setSettings({ theme: isDark ? 'light' : 'dark' })}
              className="rounded-full p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
              aria-label="Toggle theme"
              data-theme={theme}
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Brings the hidden laptop sidebar back */}
      <button
        onClick={sidebar.toggle}
        className={cn(
          'fixed left-4 top-4 z-30 hidden items-center gap-2 rounded-2xl border bg-background/90 p-2.5 text-muted-foreground shadow-lg backdrop-blur transition hover:text-foreground lg:flex',
          sidebar.hidden ? 'translate-x-0 opacity-100 delay-150' : 'pointer-events-none -translate-x-4 opacity-0',
        )}
        aria-label="Show sidebar"
        title="Show sidebar (Ctrl+B)"
        tabIndex={sidebar.hidden ? 0 : -1}
        data-sidebar-open
      >
        <PanelLeftOpen className="h-5 w-5" />
      </button>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/85 px-4 py-3 backdrop-blur-xl lg:hidden">
        <Logo />
        {stats && <XpChip stats={stats} />}
      </header>

      <main className={cn('transition-[padding] duration-300 ease-out', sidebar.hidden ? 'lg:pl-16' : 'lg:pl-[264px]')}>
        {/* wide screens use the space: wider still when the sidebar is hidden */}
        <div className={cn('mx-auto w-full px-4 pb-32 pt-6 md:px-8 lg:pb-12 lg:pt-10', sidebar.hidden ? 'max-w-[1680px] lg:px-12' : 'max-w-[1440px]')}>{children}</div>
      </main>

      {/* "Ask Ms. Noor" AI tutor — on every app page */}
      <ChatBot />

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        {/* phones: six tabs (Mistakes is reached from Home and Plan) */}
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1 pt-2">
          {NAV.filter((n) => n.to !== '/mistakes').map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn('flex min-w-0 flex-1 flex-col items-center gap-1 pb-2 text-[11px] transition-colors', isActive ? 'font-semibold text-foreground' : 'text-muted-foreground')
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.6} fill={isActive ? 'currentColor' : 'none'} fillOpacity={isActive ? 0.15 : 0} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}

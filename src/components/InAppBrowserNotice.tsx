import { Copy, ExternalLink, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { inAppBrowser } from '@/lib/firebase'
import { Button } from './ui/button'
import { cn } from '@/lib/utils'

/**
 * Shown when StudyDuel is opened inside another app's browser (Instagram, Facebook, TikTok…), where Google blocks
 * sign-in. Explains how to switch to Chrome/Safari and offers one-tap ways to do it.
 */
export function InAppBrowserNotice({ className }: { className?: string }) {
  const app = inAppBrowser()
  if (!app) return null
  const android = /Android/i.test(navigator.userAgent)
  const url = location.href
  const chromeIntent = `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied — paste it into Chrome or Safari.')
    } catch {
      toast.message(url)
    }
  }
  return (
    <div className={cn('rounded-3xl border border-gold/40 bg-gold-soft/60 p-4 text-left text-sm', className)} role="alert">
      <p className="flex items-center gap-2 font-semibold text-gold">
        <TriangleAlert className="h-4 w-4" /> Open StudyDuel in your browser to sign in
      </p>
      <p className="mt-1 text-foreground/80">
        Google sign-in doesn't work inside {app}'s built-in browser. Tap the <b>⋯</b> menu and choose <b>Open in browser</b>
        {android ? ' (Chrome)' : ' (Safari)'} — or use a button below.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {android && (
          <Button asChild size="sm" variant="coral">
            <a href={chromeIntent}>
              <ExternalLink /> Open in Chrome
            </a>
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={copy}>
          <Copy /> Copy link
        </Button>
      </div>
    </div>
  )
}

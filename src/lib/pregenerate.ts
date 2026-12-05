/**
 * Right after a chapter is added, prepare the main study content in the background (one request at a time),
 * so each tab is already saved by the time the student opens it — and a refresh never loses work in progress.
 * Opening a tab while its content is still being prepared simply joins the same request.
 */
import { generate } from './aiClient'
import { getSettings } from './settings'
import { P } from './params'
import { saveDeck } from './cards'

const started = new Set<string>()

export function pregenerate(docId: string) {
  if (started.has(docId)) return
  started.add(docId)
  void (async () => {
    const s = getSettings()
    // Only the tabs students open first. Preparing everything at once used up the free AI quota, which
    // made every other request (study plan, mind map, podcast…) wait or fail; the rest are made on demand.
    // explanation and summary start together (the summary is short and fast), so the Summary tab is usually
    // ready before the student gets to it; then flashcards and the mind map, one at a time
    const steps: (() => Promise<unknown>)[] = [
      () => Promise.allSettled([generate('explain', { docId, params: P.explain(s) }), generate('summary', { docId, params: P.summary(s) })]),
      async () => saveDeck(docId, await generate('flashcards', { docId, params: P.flashcards(s) })),
      () => generate('mindmap', { docId, params: P.mindmap(s) }),
    ]
    for (const step of steps) {
      try {
        await step()
      } catch {
        // offline / quota — the tab will offer a retry when opened
      }
    }
  })()
}

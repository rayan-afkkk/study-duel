/** "Load demo data" — inserts a full sample chapter with all AI content, no API calls. */
import { toast } from 'sonner'
import { db } from './db'
import { chunkPage } from './ingest'
import { putCached } from './aiClient'
import { DEFAULT_SETTINGS as D, P } from './params'
import { newCardFields } from './sm2'
import { uid } from './utils'
import {
  DEMO_EXPLAIN,
  DEMO_FLASHCARDS,
  DEMO_MCQS,
  DEMO_MINDMAP,
  DEMO_PAGES,
  DEMO_PAPERS,
  DEMO_PODCAST,
  DEMO_SUMMARY,
  DEMO_TITLE,
  DEMO_BOSS,
  DEMO_VOICE,
  DEMO_BATTLE,
  DEMO_EXPERIMENT,
} from './demoContent'
import { getCached } from './aiClient'
import { PROGRESS_EVENT } from './progress'
import { todayISO } from './utils'

export const DEMO_ID = 'demo-force-motion'

/** Newer demo content (separate question sets, chapter experiment) — added to existing demo chapters too. */
export async function seedDemoExtras() {
  const extras: [Parameters<typeof putCached>[0], Record<string, unknown>, unknown][] = [
    ['mcqs', P.mcqs(D), DEMO_MCQS],
    ['mcqs', P.mcqs(D, 'boss'), DEMO_BOSS],
    ['mcqs', P.mcqs(D, 'voice'), DEMO_VOICE],
    ['mcqs', P.mcqs(D, 'battle'), DEMO_BATTLE],
    ['experiment', P.experiment(D), DEMO_EXPERIMENT],
  ]
  for (const [task, params, data] of extras) if (!(await getCached(task, DEMO_ID, params))) await putCached(task, DEMO_ID, params, data)
}

export async function loadDemoData() {
  const existing = await db.documents.get(DEMO_ID)
  if (existing) {
    await seedDemoExtras()
    return DEMO_ID
  }

  await db.transaction('rw', [db.documents, db.chunks, db.aiCache, db.cards, db.attempts, db.xp, db.mistakes, db.meta], async () => {
    await db.documents.add({
      id: DEMO_ID,
      title: DEMO_TITLE,
      kind: 'text',
      createdAt: Date.now(),
      pageCount: DEMO_PAGES.length,
      isDemo: true,
      subject: 'Physics',
      color: 0,
    })
    await db.chunks.bulkAdd(DEMO_PAGES.flatMap((t, i) => chunkPage(DEMO_ID, i + 1, t)))

    await putCached('explain', DEMO_ID, P.explain(D), DEMO_EXPLAIN)
    await putCached('summary', DEMO_ID, P.summary(D), DEMO_SUMMARY)
    await putCached('flashcards', DEMO_ID, P.flashcards(D), DEMO_FLASHCARDS)
    await putCached('mcqs', DEMO_ID, P.mcqs(D), DEMO_MCQS)
    await putCached('mindmap', DEMO_ID, P.mindmap(D), DEMO_MINDMAP)
    await putCached('podcast', DEMO_ID, P.podcast(D), DEMO_PODCAST)
    for (const [board, paper] of Object.entries(DEMO_PAPERS)) {
      await putCached('guessPaper', DEMO_ID, P.guessPaper(D, board, { mcqCount: 10, shortCount: 6, longCount: 3 }), paper)
    }
    await putCached('pickSimulation', DEMO_ID, P.pickSimulation(), {
      simulationId: 'incline',
      reason: 'The chapter is about forces, F = ma and friction — the inclined-plane lab shows all three.',
    })

    await db.cards.bulkAdd(DEMO_FLASHCARDS.cards.map((c) => ({ id: uid(), docId: DEMO_ID, ...c, ...newCardFields() })))

  })
  await seedDemoExtras()
  window.dispatchEvent(new CustomEvent(PROGRESS_EVENT))
  return DEMO_ID
}

/** Loads the demo chapter; on failure (storage full or blocked, e.g. some private windows) shows a clear message. */
export async function tryLoadDemo(): Promise<boolean> {
  try {
    await loadDemoData()
    return true
  } catch {
    toast.error('Could not load the demo chapter. Your browser storage may be full or blocked (private mode?).')
    return false
  }
}

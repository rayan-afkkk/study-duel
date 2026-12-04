/** The flashcard deck lives in IndexedDB; AI results are turned into cards exactly once per chapter. */
import type { FlashcardsData } from '@shared/schemas'
import { db } from './db'
import { newCardFields } from './sm2'
import { uid } from './utils'

/**
 * Create the deck from AI flashcards. The check and the insert run in ONE transaction, so the background
 * preparer and the Flashcards tab can't both add the deck at the same time (which used to double it).
 */
export function saveDeck(docId: string, data: FlashcardsData, replace = false) {
  return db.transaction('rw', db.cards, async () => {
    if (!replace && (await db.cards.where('docId').equals(docId).count()) > 0) return
    if (replace) await db.cards.where('docId').equals(docId).delete()
    const seen = new Set<string>()
    const rows = data.cards
      .filter((c) => c.front?.trim() && c.back?.trim())
      .filter((c) => {
        const k = c.front.trim().toLowerCase()
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .map((c) => ({ id: uid(), docId, front: c.front.trim(), back: c.back.trim(), page: c.page ?? null, ...newCardFields() }))
    await db.cards.bulkAdd(rows)
  })
}

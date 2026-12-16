import { relevantPages } from './relevant'
/** "Ask Ms. Noor" — the in-app AI tutor. Conversations are saved per chapter on this device. */
import type { ChatData } from '@shared/schemas'
import { callAiStream, fixPages } from './aiClient'
import { db, getDocContext, type ChatMsg } from './db'
import { getSettings } from './settings'
import { uid } from './utils'

export const chatKey = (docId?: string) => (docId ? `doc:${docId}` : 'general')
const MAX_SAVED = 60

export async function loadChat(key: string): Promise<ChatMsg[]> {
  return (await db.chats.get(key))?.messages ?? []
}

export function saveChat(key: string, messages: ChatMsg[], docId?: string) {
  return db.chats.put({ key, docId, messages: messages.slice(-MAX_SAVED), updatedAt: Date.now() })
}

export const clearChat = (key: string) => db.chats.delete(key)

/** Chapter tools and app pages Ms. Noor is allowed to link to. */
export const CHAT_TABS = ['explain', 'pictures', 'summary', 'flashcards', 'mcqs', 'mindmap', 'podcast', 'experiments', 'paper', 'arena'] as const
export const CHAT_PAGES = ['/app', '/plan', '/mistakes', '/groups', '/profile'] as const

function cleanActions(actions: ChatData['actions'], inChapter: boolean): ChatMsg['actions'] {
  const out: NonNullable<ChatMsg['actions']> = []
  for (const a of actions ?? []) {
    const label = String(a.label ?? '').trim().slice(0, 40)
    if (!label) continue
    if (a.type === 'tab' && inChapter && (CHAT_TABS as readonly string[]).includes(a.target)) out.push({ type: 'tab', target: a.target, label })
    else if (a.type === 'page' && (CHAT_PAGES as readonly string[]).includes(a.target)) out.push({ type: 'page', target: a.target, label })
    if (out.length >= 2) break
  }
  return out
}

/** Ask Ms. Noor. In a chapter she answers from it (with page numbers); elsewhere she's a general tutor + app guide. */
export async function askNoor(opts: {
  question: string
  history: ChatMsg[]
  docId?: string
  tab?: string
  signal?: AbortSignal
  teacher?: { id: string; name: string; persona: string; subjects?: string }
  /** the answer so far, while the AI is still writing it */
  onText?: (text: string) => void
}): Promise<ChatMsg> {
  const s = getSettings()
  let context: string | undefined
  let docTitle: string | undefined
  let pageCount: number | undefined
  if (opts.docId) {
    const doc = await db.documents.get(opts.docId)
    if (doc) {
      context = relevantPages(await getDocContext(opts.docId), [opts.question, ...opts.history.filter((m) => m.role === 'user').slice(-2).map((m) => m.text)].join(' '))
      docTitle = doc.title
      pageCount = doc.pageCount
    }
  }
  const history = opts.history
    .filter((m) => !m.error && !m.notice)
    .slice(-8)
    .map((m) => ({ role: m.role, text: m.text.slice(0, 1200) }))
  const payload = { question: opts.question, history, context, docTitle, tab: opts.tab, language: s.language, teacherName: opts.teacher?.name, persona: opts.teacher?.persona, subjects: opts.teacher?.subjects }
  const res = await callAiStream('chat', payload, (t) => opts.onText?.(t), { signal: opts.signal })
  const d = fixPages(res.data, pageCount)
  return {
    id: uid(),
    role: 'assistant',
    text: d.answer.trim(),
    pages: context ? d.pages : [],
    suggestions: (d.suggestions ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 3),
    actions: cleanActions(d.actions, Boolean(context)),
    image: d.video ? undefined : d.image?.trim().slice(0, 700) || undefined,
    video: d.video?.trim().slice(0, 900) || undefined,
    teacherId: opts.teacher?.id,
    subject: d.subject?.trim().toLowerCase() || undefined,
    at: Date.now(),
  }
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Loader2, MessageCircle, RefreshCw, Send, Sparkles, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import type { ChatMsg } from '@/lib/db'
import { db } from '@/lib/db'
import { askNoor, chatKey, clearChat, loadChat, saveChat } from '@/lib/chat'
import { setSettings, useSettings } from '@/lib/settings'
import { speakOnce, stopSpeaking, ttsSupported } from '@/lib/speech'
import { cloudVoiceOn } from '@/lib/cloudVoice'
import { TeacherFace } from '@/components/TeacherFace'
import { ChatPicture } from './ChatPicture'
import { ChatVideo } from './ChatVideo'
import { getTeacher, type Teacher } from '@/lib/teachers'
import { coveredSubjects, detectSubject, SUBJECT_LABEL, SUBJECTS, subjectList, subjectsOf, teacherFor, teaches, type Subject } from '@/lib/subjects'
import { toast } from 'sonner'
import { MicButton } from '@/components/MicButton'
import { PageBadge } from '@/components/DocViewer'
import { Inline } from '@/components/RichText'
import { cn, uid } from '@/lib/utils'
import { useIsPhone } from '@/hooks/useMediaQuery'
import { useCall } from '@/components/call/CallProvider'

const CHAPTER_STARTERS = ['Explain this chapter simply', 'What are the most important points?', 'Quiz me with one question', 'Give me a real-life example']
const GENERAL_STARTERS = ['What can you help me with?', 'How do I add a chapter?', 'How do live battles work?', 'Give me a study tip for exams']

/** Renders an answer: paragraphs, "- " bullet lists and **bold**. */
function NoorText({ text, urdu }: { text: string; urdu: boolean }) {
  const blocks: { type: 'p' | 'ul'; lines: string[] }[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) {
      blocks.push({ type: 'p', lines: [] })
      continue
    }
    const bullet = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/)
    const last = blocks[blocks.length - 1]
    if (bullet) {
      if (last?.type === 'ul') last.lines.push(bullet[1])
      else blocks.push({ type: 'ul', lines: [bullet[1]] })
    } else if (last?.type === 'p' && last.lines.length) last.lines.push(line)
    else blocks.push({ type: 'p', lines: [line] })
  }
  return (
    <div className={cn('space-y-2 text-[15px] leading-relaxed', urdu && 'urdu')}>
      {blocks
        .filter((b) => b.lines.length)
        .map((b, i) =>
          b.type === 'ul' ? (
            <ul key={i} className="space-y-1">
              {b.lines.map((l, j) => (
                <li key={j} className="flex gap-2">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-coral" />
                  <span>
                    <Inline text={l} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p key={i}>
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  <Inline text={l} />
                </Fragment>
              ))}
            </p>
          ),
        )}
    </div>
  )
}

/**
 * The AI teacher chat (the student's chosen teacher, Ms. Noor by default). Floating pill + panel on every app page
 * (chapter-aware inside a chapter), or, with `page`, the full chat of the Teacher tab for the chapter picked there.
 */
export function ChatBot({ page = false, chapterId }: { page?: boolean; chapterId?: string } = {}) {
  const location = useLocation()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const phone = useIsPhone()
  const s = useSettings()
  // during a call the call panel takes the bottom-right corner
  const inCall = useCall().state.status !== 'idle'
  const urdu = s.language === 'ur'

  const routeDoc = location.pathname.match(/^\/doc\/([^/]+)/)?.[1]
  const docId = page ? chapterId : routeDoc
  const tab = !page && docId ? params.get('tab') ?? 'explain' : undefined
  const teacher = getTeacher(s.teacher)
  const askLabel = `Ask ${teacher.short}`
  const key = chatKey(docId)
  const [docTitle, setDocTitle] = useState<string>()
  useEffect(() => {
    let alive = true
    if (!docId) setDocTitle(undefined)
    else db.documents.get(docId).then((d) => alive && setDocTitle(d?.title))
    return () => {
      alive = false
    }
  }, [docId])

  const [openState, setOpen] = useState(false)
  const open = page || openState
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [input, setInput] = useState('')
  // which conversation is waiting for an answer (switching chapters mid-answer must not block the other chat)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  /** the answer as it streams in */
  const [streamText, setStreamText] = useState('')
  const pending = pendingKey === key
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const keyRef = useRef(key)
  keyRef.current = key
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // load the conversation for this chapter (or the general one)
  useEffect(() => {
    let alive = true
    loadChat(key).then((m) => alive && setMessages(m))
    return () => {
      alive = false
    }
  }, [key])

  // keep the newest message in view (also while an answer streams in, every ~2 lines)
  const streamStep = streamText ? Math.floor(streamText.length / 120) : -1
  useEffect(() => {
    if (!open) return
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages.length, pending, open, streamStep])

  useEffect(() => {
    if (!open) return
    if (!phone) setTimeout(() => inputRef.current?.focus(), 50)
    if (page) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, phone])

  // stop talking when the panel closes
  useEffect(() => {
    if (!open && speakingId) {
      stopSpeaking()
      setSpeakingId(null)
    }
  }, [open, speakingId])

  /** The teacher who wrote a message (older messages: the current teacher). */
  const teacherOf = (m: ChatMsg) => (m.teacherId ? getTeacher(m.teacherId) : teacher)

  /** Hand the chat to the teacher of `subject`: pick them, tell the student, and note it in the conversation. */
  const handOver = (to: Teacher, subject: Subject): ChatMsg => {
    setSettings({ teacher: to.id })
    toast(`${to.short} is taking over`, { description: `${SUBJECT_LABEL[subject]} is ${to.short}’s subject.` })
    return { id: uid(), role: 'assistant', notice: true, teacherId: to.id, text: `${to.short} took over for ${SUBJECT_LABEL[subject]}`, at: Date.now() }
  }
  /** Nobody in the app teaches `subject`: a kind "not my subject" from the current teacher. */
  const notMySubject = (t: Teacher, subject: Subject): ChatMsg => ({
    id: uid(),
    role: 'assistant',
    teacherId: t.id,
    subject,
    at: Date.now(),
    text: `Sorry, **${SUBJECT_LABEL[subject]}** isn’t my subject, and StudyDuel doesn’t have a ${SUBJECT_LABEL[subject]} teacher yet. Our teachers cover ${coveredSubjects()}. Ask me anything about ${subjectList(subjectsOf(t))}!`,
  })

  /** `base` = the conversation to continue from (a retry passes the history without the failed turn). */
  const send = async (raw: string, base: ChatMsg[] = messages) => {
    const q = raw.trim()
    if (!q || pending) return
    const sendKey = key
    const history = base.filter((m) => !m.error)
    const userMsg: ChatMsg = { id: uid(), role: 'user', text: q.slice(0, 2000), at: Date.now() }
    const next = [...history, userMsg]
    setMessages(next)
    void saveChat(sendKey, next, docId)
    setInput('')
    setPendingKey(sendKey)
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const show = (list: ChatMsg[]) => {
      void saveChat(sendKey, list, docId)
      if (keyRef.current === sendKey) setMessages(list)
    }
    let convo = next
    try {
      setStreamText('')
      let who = teacher
      // 1) a quick word check: hand the question to the right teacher before asking anyone
      const guess = detectSubject(userMsg.text)
      if (guess && !teaches(who, guess)) {
        const owner = teacherFor(guess)
        if (!owner) return show([...convo, notMySubject(who, guess)])
        convo = [...convo, handOver(owner, guess)]
        show(convo)
        who = owner
      }
      const ask = (t: Teacher) =>
        askNoor({
          question: userMsg.text,
          history,
          docId,
          tab,
          signal: ctrl.signal,
          teacher: { id: t.id, name: t.name, persona: t.persona, subjects: subjectList(subjectsOf(t)) },
          onText: (txt) => keyRef.current === sendKey && !ctrl.signal.aborted && setStreamText(txt),
        })
      let reply = await ask(who)
      // 2) the AI's double-check: it says which subject the question was about
      const said = reply.subject as Subject | undefined
      if (said && (SUBJECTS as readonly string[]).includes(said) && !teaches(who, said)) {
        const owner = teacherFor(said)
        if (!owner) reply = notMySubject(who, said)
        else if (owner.id !== who.id) {
          convo = [...convo, handOver(owner, said)]
          show(convo)
          setStreamText('')
          reply = await ask(owner)
        }
      }
      const after = [...convo, reply]
      await saveChat(sendKey, after, docId)
      if (keyRef.current === sendKey) setMessages(after)
    } catch (e) {
      if (ctrl.signal.aborted) return
      const err: ChatMsg = { id: uid(), role: 'assistant', text: (e as Error).message || 'Something went wrong.', error: true, at: Date.now() }
      if (keyRef.current === sendKey) setMessages([...convo, err])
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null
      setStreamText('')
      setPendingKey((k) => (k === sendKey ? null : k))
    }
  }

  const stop = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setPendingKey(null)
  }

  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user')
    if (!lastUser) return
    // resend the last question from the conversation as it was before that question
    void send(lastUser.text, messages.slice(0, messages.lastIndexOf(lastUser)))
  }

  const speak = async (m: ChatMsg) => {
    if (!ttsSupported() && !cloudVoiceOn()) return
    if (speakingId === m.id) {
      stopSpeaking()
      setSpeakingId(null)
      return
    }
    setSpeakingId(m.id)
    const plain = m.text.replace(/\*\*/g, '').replace(/^\s*[-•*]\s+/gm, '')
    const t = teacherOf(m)
    await speakOnce(plain, s.language, 1, { gender: t.voice, voiceId: t.voiceId, pitch: t.pitch, rate: t.rate })
    setSpeakingId((cur) => (cur === m.id ? null : cur))
  }

  const act = (a: NonNullable<ChatMsg['actions']>[number]) => {
    if (a.type === 'tab' && docId) nav(`/doc/${docId}?tab=${a.target}`)
    else if (a.type === 'page') nav(a.target)
    if (phone) setOpen(false)
  }

  const clear = async () => {
    if (!messages.length || !confirm(`Clear this conversation with ${teacher.short}?`)) return
    stop()
    await clearChat(key)
    setMessages([])
  }

  const starters = docId ? CHAPTER_STARTERS : GENERAL_STARTERS
  const lastAssistant = useMemo(() => [...messages].reverse().find((m) => m.role === 'assistant' && !m.error), [messages])

  // phones: the group chat's message box and the call panel sit where the bubble would be
  // and on quizzes / flashcards / arena the bubble would sit on top of the Next and answer buttons
  const focusTab = !!docId && ['mcqs', 'flashcards', 'arena'].includes(tab ?? '')
  const hideBubble = phone && ((/^\/groups\/[^/]+/.test(location.pathname) && params.get('tab') === 'chat') || inCall || focusTab)

  // the Teacher tab shows the full chat itself, so the floating one steps aside there
  if (!page && location.pathname.startsWith('/teacher')) return null

  return (
    <>
      <AnimatePresence>
        {!page && !open && !hideBubble && (
          <motion.button
            key="fab"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            onClick={() => setOpen(true)}
            className={cn(
              'no-print fixed bottom-[calc(84px+env(safe-area-inset-bottom))] z-40 flex items-center gap-2 rounded-full bg-coral p-1.5 pr-4 text-white shadow-xl shadow-coral/30 lg:bottom-6',
              inCall ? 'right-[470px]' : 'right-4 lg:right-6',
            )}
            aria-label={`${askLabel}, your AI teacher`}
            data-chatbot-open
          >
            <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-white/15">
              <TeacherFace teacher={teacher} size={40} />
            </span>
            <span className="text-sm font-semibold">{askLabel}</span>
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            role="dialog"
            aria-label={`Chat with ${teacher.short}`}
            initial={page ? false : phone ? { y: '100%' } : { opacity: 0, y: 20, scale: 0.97 }}
            animate={phone ? { y: 0 } : { opacity: 1, y: 0, scale: 1 }}
            exit={phone ? { y: '100%' } : { opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className={cn(
              page ? 'surface flex h-full min-h-[520px] flex-col overflow-hidden p-0' : 'no-print fixed z-50 flex flex-col overflow-hidden border bg-card shadow-2xl',
              page ? '' : phone ? 'inset-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]' : 'bottom-6 right-6 h-[min(680px,calc(100vh-48px))] w-[410px] rounded-4xl',
            )}
            data-chatbot
          >
            {/* header */}
            <div className="flex items-center gap-3 border-b px-4 py-3">
              <TeacherFace teacher={teacher} speaking={pending || !!speakingId} size={44} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold leading-tight">{teacher.name}</p>
                <p className="truncate text-xs text-muted-foreground">{docTitle ? `Helping with: ${docTitle}` : 'Your AI study buddy'}</p>
              </div>
              {messages.length > 0 && (
                <button onClick={clear} className="rounded-full p-2.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground" aria-label="Clear conversation" title="Clear conversation">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              {!page && <button onClick={() => setOpen(false)} className="rounded-full p-2.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground" aria-label="Close chat">
                <X className="h-5 w-5" />
              </button>}
            </div>

            {/* messages */}
            <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" data-chatbot-messages>
              {messages.length === 0 && (
                <div className="flex flex-col items-center px-2 pt-4 text-center">
                  <TeacherFace teacher={teacher} size={88} />
                  <p className="mt-3 font-serif text-3xl leading-tight">Assalam-o-Alaikum! 👋</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {docTitle
                      ? `I've read “${docTitle}”. Ask me anything about it — I'll show you the exact page.`
                      : 'Ask me anything you’re studying, or how to use StudyDuel. Open a chapter and I’ll answer from it.'}
                  </p>
                  <div className="mt-5 flex w-full flex-col gap-2">
                    {starters.map((t) => (
                      <button key={t} onClick={() => send(t)} className="rounded-2xl border bg-secondary/40 px-4 py-2.5 text-left text-sm transition hover:border-coral/50 hover:bg-secondary">
                        <Sparkles className="mr-2 inline h-3.5 w-3.5 text-gold" />
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) =>
                m.notice ? (
                  <div key={m.id} className="flex justify-center" data-chat-notice>
                    <span className="flex items-center gap-2 rounded-full bg-gold-soft px-3 py-1.5 text-xs font-semibold text-gold">
                      <span className="overflow-hidden rounded-full">
                        <TeacherFace teacher={teacherOf(m)} size={20} />
                      </span>
                      {m.text}
                    </span>
                  </div>
                ) : m.role === 'user' ? (
                  <div key={m.id} className="flex justify-end" data-chat-msg="user">
                    <div className={cn('max-w-[85%] whitespace-pre-wrap break-words rounded-3xl rounded-br-md bg-coral px-4 py-2.5 text-[15px] text-white', urdu && 'urdu')}>{m.text}</div>
                  </div>
                ) : (
                  <div key={m.id} className="flex gap-2" data-chat-msg={m.error ? 'error' : 'assistant'}>
                    <div className="mt-1 h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary">
                      <TeacherFace teacher={teacherOf(m)} speaking={speakingId === m.id} size={32} />
                    </div>
                    <div className="min-w-0 max-w-[88%] flex-1">
                      <div className={cn('rounded-3xl rounded-tl-md px-4 py-3', m.error ? 'border border-coral/40 bg-coral-soft/50' : 'bg-secondary')}>
                        {m.error ? <p className="text-sm">{m.text}</p> : <NoorText text={m.text} urdu={urdu} />}
                        {!m.error && m.image && <ChatPicture prompt={m.image} />}
                        {!m.error && m.video && <ChatVideo prompt={m.video} />}
                        {!!m.pages?.length && docId && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {m.pages.map((p) => (
                              <PageBadge key={p} page={p} docId={docId} />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {m.error ? (
                          <button onClick={retry} disabled={pending} className="flex items-center gap-1.5 rounded-full bg-coral px-3 py-1.5 text-xs font-semibold text-white">
                            <RefreshCw className="h-3.5 w-3.5" /> Try again
                          </button>
                        ) : (
                          <>
                            {(ttsSupported() || cloudVoiceOn()) && (
                              <button
                                onClick={() => speak(m)}
                                className="rounded-full p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                                aria-label={speakingId === m.id ? 'Stop reading' : 'Read aloud'}
                                title={speakingId === m.id ? 'Stop reading' : 'Read aloud'}
                              >
                                {speakingId === m.id ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                              </button>
                            )}
                            {m.actions?.map((a) => (
                              <button key={a.type + a.target} onClick={() => act(a)} className="flex items-center gap-1 rounded-full border border-coral/40 px-3 py-1 text-xs font-semibold text-coral transition hover:bg-coral-soft">
                                {a.label} <ArrowRight className="h-3 w-3" />
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                      {m === lastAssistant && !pending && !!m.suggestions?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.suggestions.map((sug) => (
                            <button key={sug} onClick={() => send(sug)} className={cn('rounded-full border bg-card px-3 py-1.5 text-left text-xs transition hover:border-coral/50', urdu && 'urdu')}>
                              {sug}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ),
              )}

              {pending && streamText && (
                <div className="flex gap-2" data-chat-msg="streaming">
                  <div className="mt-1 h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary">
                    <TeacherFace teacher={teacher} speaking size={32} />
                  </div>
                  <div className="min-w-0 max-w-[88%] flex-1 rounded-3xl rounded-tl-md bg-secondary px-4 py-3">
                    <NoorText text={streamText} urdu={urdu} />
                  </div>
                </div>
              )}
              {pending && !streamText && (
                <div className="flex items-center gap-2" data-chat-typing>
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-secondary">
                    <TeacherFace teacher={teacher} speaking size={32} />
                  </div>
                  <div className="flex items-center gap-1 rounded-3xl rounded-tl-md bg-secondary px-4 py-3">
                    {[0, 1, 2].map((d) => (
                      <motion.span key={d} className="h-1.5 w-1.5 rounded-full bg-muted-foreground" animate={{ y: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 0.9, delay: d * 0.15 }} />
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">{docId ? 'Reading the chapter…' : 'Thinking…'}</span>
                </div>
              )}
            </div>

            {/* composer */}
            <form
              className="flex items-end gap-2 border-t p-3"
              onSubmit={(e) => {
                e.preventDefault()
                send(input)
              }}
            >
              <MicButton lang={s.language} continuous={false} onText={(t, final) => (final ? void send(t) : setInput(t))} className="h-11 w-11 shrink-0" />
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value.slice(0, 2000))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send(input)
                  }
                }}
                placeholder={docId ? 'Ask about this chapter…' : `Ask ${teacher.short} anything…`}
                aria-label={`Message ${teacher.short}`}
                className={cn(
                  'max-h-32 min-h-[44px] flex-1 resize-none rounded-3xl border bg-secondary/50 px-4 py-2.5 text-[15px] leading-snug focus:border-coral focus:outline-none focus:ring-2 focus:ring-coral/30',
                  urdu && 'urdu',
                )}
                style={{ height: Math.min(128, 44 + Math.max(0, input.split('\n').length - 1) * 20) }}
              />
              {pending ? (
                <button type="button" onClick={stop} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground" aria-label="Stop">
                  <Square className="h-4 w-4" />
                </button>
              ) : (
                <button type="submit" disabled={!input.trim()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-coral text-white transition disabled:opacity-40" aria-label="Send">
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              )}
            </form>
            <p className="px-4 pb-2 text-center text-[10px] text-muted-foreground">
              <MessageCircle className="mr-1 inline h-3 w-3" />
              {teacher.short} is an AI and can make mistakes — check important facts in your book.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

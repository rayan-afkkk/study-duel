/**
 * Prompt builders for every AI task. Each returns system + user text; the document context is
 * injected separately so the runner can trim it to each provider's budget.
 */
import type { AiRequest, AiTask, Difficulty, Language, StudyMode } from '../../shared/schemas.js'
import { geminiEnabled } from './providers.js'

type Payload = AiRequest['payload']

export interface TaskSpec {
  vision?: boolean
  temperature: number
  /** build(payload) → system prompt + user instruction (context appended by runner) */
  build(p: Payload): { system: string; user: string }
  /** whether this task needs document context */
  usesContext: boolean
}

const TEACHER = `You are StudyDuel, a warm, brilliant teacher for school students in Pakistan (grades 6–12, Matric, O-Levels).
You explain so clearly that a 12-year-old understands. Use short sentences, everyday Pakistani examples (cricket, rickshaws, pani, load-shedding, bazaar),
and never invent facts that contradict the source material. The source text is split into pages marked like "[Page 3]"; cite page numbers from those markers.
Formulas: write every maths or physics formula in LaTeX between single dollar signs, e.g. $F = ma$, $v^2 = u^2 + 2as$, and every chemical
formula or reaction with mhchem, e.g. $\\ce{H2O}$, $\\ce{2H2 + O2 -> 2H2O}$. Never use $ for anything else (write money as "Rs 50").
Simple values with units need no LaTeX ("5 N", "10 m/s").`

/** What Ms. Noor knows about the app, so she can answer "how do I…?" questions. */
const APP_GUIDE = `StudyDuel features (use these exact names when guiding the student):
- Add a chapter: Home → "Add chapter" → upload a PDF (scanned PDFs work too), take photos of book pages, or paste notes.
- Inside a chapter, tabs: Explanation (topic-by-topic, read aloud, "Page X" buttons open the source page), Pictures (an illustrated story of the chapter),
  Summary, Flashcards (spaced repetition: Again/Hard/Easy), MCQs (timed test), Mind Map, Podcast (two hosts discuss the chapter),
  Experiments (interactive lab + animations), Guess Paper (Sindh/Federal Board/O-Levels pattern, printable), Arena (Boss battle, Explain it back,
  Handwriting grading from a photo, Voice quiz).
- "Language & level" button: English / Urdu / Roman Urdu, Easy/Medium/Hard, Concept or SLO-based.
- Plan page: a day-by-day study plan up to the exam date. Mistakes page: every wrong answer saved for revision.
- Groups (sign in with Google): up to 10 members, invite by 6-digit code or QR; Live battle (Kahoot-style), group chat, voice call + screen share,
  shared chapters, doubt board (AI answers first), focus room (shared 25-minute timer), leaderboard and weekly report card.
- XP, levels, streaks and badges reward studying. Account page: theme (light/dark), name, badges, "Delete local data".
- Everything a student uploads stays on their own device; the demo chapter works offline.`

export function languageRule(lang: Language = 'en') {
  switch (lang) {
    case 'ur':
      return 'Write every student-facing string in Urdu script (اردو). Keep scientific terms in English in brackets the first time, e.g. قوت (Force). JSON keys stay in English.'
    case 'roman':
      return "Write every student-facing string in Roman Urdu (Urdu in English letters), e.g. 'Force aik push ya pull hoti hai'. Keep scientific terms in English. JSON keys stay in English."
    default:
      return 'Write in simple, friendly English.'
  }
}

function levelRule(d: Difficulty = 'medium', m: StudyMode = 'concept') {
  const diff = {
    easy: 'Difficulty: EASY — direct recall and simple understanding.',
    medium: 'Difficulty: MEDIUM — understanding and application.',
    hard: 'Difficulty: HARD — multi-step application, analysis, tricky distractors.',
  }[d]
  const mode =
    m === 'slo'
      ? 'Mode: SLO-based — align with Student Learning Outcomes of the Pakistani national curriculum; phrase items as "Students should be able to…" outcomes (define, explain, calculate, compare).'
      : 'Mode: Concept-based — focus on deep conceptual understanding and real-life reasoning.'
  return `${diff}\n${mode}`
}

/** Different question sets for each game so the MCQ test, boss battle, voice quiz and live battle don't repeat. */
const MCQ_STYLES: Record<string, string> = {
  test: 'Style: a balanced exam-style test covering every topic (definitions, understanding and application).',
  boss: 'Style: BOSS BATTLE — challenging APPLICATION and reasoning questions: short numericals, "what happens if…", real-life scenarios, and common misconceptions. No simple definition recall.',
  voice: 'Style: VOICE QUIZ — questions will be READ ALOUD and answered by voice. Keep each question under 20 words; options 1–4 words each; no symbols or formulas that are hard to say; never "all/none of the above".',
  battle: 'Style: LIVE BATTLE — quick-fire, fun questions answerable within 15 seconds, varied across the chapter.',
}

const avoidRule = (avoid: unknown) =>
  Array.isArray(avoid) && avoid.length
    ? `\nDo NOT repeat or rephrase any of these existing questions — ask about different facts or angles:\n${avoid
        .slice(0, 40)
        .map((q) => `- ${String(q).slice(0, 140)}`)
        .join('\n')}`
    : ''

const common = (p: Payload) => `${languageRule(p.language)}\n${levelRule(p.difficulty, p.mode)}`
const n = (v: unknown, d: number) => (typeof v === 'number' && v > 0 ? Math.min(v, 60) : d)

export const TASK_SPECS: Record<AiTask, TaskSpec> = {
  explain: {
    temperature: 0.5,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Create a complete topic-by-topic explanation of this chapter.
${common(p)}
- Cover EVERY important topic in order (usually 4–8 topics).
- "content": 2–4 short paragraphs separated by "\\n\\n". Use **bold** for key terms. Explain like to a young student, with a relatable example.
- "keyPoints": 3–5 bullet facts. "example": one real-life example. "pages": source page numbers used.
- "diagram": when a process, cycle, classification or cause→effect helps, give a small Mermaid flowchart ("flowchart TD" or "flowchart LR"), max 8 nodes, every label in double quotes like A["Label"], no parentheses or special characters outside quotes. Otherwise null.
- "chart": only when numbers are compared (e.g. speeds, masses, percentages), give {type:"bar"|"line"|"pie", title, data:[{label,value}]}. Otherwise null.`,
    }),
  },
  summary: {
    temperature: 0.4,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Write a one-page overview summary of the chapter.
${common(p)}
"overview": 1–2 paragraphs. "keyPoints": 6–10 key points each with its source page. "keyTerms": 5–10 important terms with one-line definitions.`,
    }),
  },
  flashcards: {
    temperature: 0.5,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Create ${n(p.count, 15)} high-quality flashcards from the chapter.
${common(p)}
Flashcards test RECALL, not multiple choice. Mix these kinds: key term → definition, formula → what each symbol means + unit,
"why…?" questions, "difference between X and Y", and a real-life example to identify. Cover the WHOLE chapter evenly.
"front": a clear question or term (short). "back": concise answer (1–3 sentences). "page": source page number.`,
    }),
  },
  mcqs: {
    temperature: 0.6,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Create ${n(p.count, 10)} multiple-choice questions from the chapter.
${common(p)}
${MCQ_STYLES[String(p.variant ?? 'test')] ?? MCQ_STYLES.test}
Each has exactly 4 options, "answer" (the correct option's text, copied exactly), "answerIndex" (0-based: the first option is 0)
of that same option, plausible distractors,
"explanation" explaining why the answer is right and the common mistake, "page" (source page), and "topic" (short topic name).
Vary the position of the correct answer.${avoidRule(p.avoid)}`,
    }),
  },
  guessPaper: {
    temperature: 0.6,
    usesContext: true,
    build: (p) => ({
      system: `${TEACHER}\nYou are also an experienced paper setter for Pakistani examination boards.`,
      user: `Create a guess paper for this chapter in the pattern of: ${String(p.board ?? 'Custom')}.
${common(p)}
Board patterns:
- "Sindh Board" (BSEK/BIEK Matric): Section A MCQs (1 mark each), Section B short-answer questions (choose from given, ~3–5 marks), Section C long/descriptive questions (~7–10 marks).
- "Federal Board" (FBISE SSC): Section A MCQs (1 mark each, 12–15), Section B short questions (2–4 marks), Section C detailed questions (5–8 marks).
- "O-Levels" (Cambridge): Paper-style structured questions with sub-parts and marks in brackets, plus a few MCQs.
- "Custom": ${n(p.mcqCount, 10)} MCQs, ${n(p.shortCount, 6)} short questions, ${n(p.longCount, 3)} long questions.
Give realistic marks per question, "totalMarks", "timeMinutes", general "instructions", and for MCQs include 4 "options". Use source pages in "page".`,
    }),
  },
  studyPlan: {
    temperature: 0.4,
    usesContext: true,
    build: (p) => ({
      system: `${TEACHER}\nYou are also an expert study coach.`,
      user: `Create a day-by-day study plan.
${languageRule(p.language)}
Today: ${String(p.today)}. Exam date: ${String(p.examDate)} (${String(p.daysLeft)} days left, one entry per day, include today, max 45 days).
Student's previous exam percentage: ${String(p.prevPercent)}%. Daily available time: ${String(p.dailyMinutes ?? 90)} minutes.
Weak topics (spend MORE time on these): ${JSON.stringify(p.weakTopics ?? [])}.
Chapter topics: ${JSON.stringify(p.topics ?? [])}.
Rules: spaced repetition (revisit weak topics every 2–3 days), mix StudyDuel tools in tasks (flashcards, MCQ test, explain-it-back, guess paper, boss battle), last 1–2 days are full revision + mock paper.
Each day: "date" (YYYY-MM-DD), "title", "topics", "tasks" (2–4 concrete tasks), "minutes". Add 3–5 motivating "tips".`,
    }),
  },
  mindmap: {
    temperature: 0.4,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Build a mind map of the whole chapter.
${languageRule(p.language)}
Return "nodes": one root node (parent null, the chapter name), 4–7 main branches, and 2–4 sub-nodes under each. Max 30 nodes.
Each node: "id" (short unique string), "label" (max 5 words), "parent" (id or null), "summary" (1–2 sentence explanation), "page".`,
    }),
  },
  podcast: {
    temperature: 0.8,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `Turn this chapter into a lively podcast conversation between two hosts:
- "A" = Ayesha, the curious host who asks questions and makes jokes.
- "B" = Bilal, the expert who explains clearly with vivid examples.
${languageRule(p.language)}
Write 16–24 lines, each 1–3 sentences, natural and fun, covering all key ideas and ending with a quick recap. Give it a catchy "title". "speaker" must be "A" or "B".`,
    }),
  },
  grade: {
    vision: true,
    temperature: 0.2,
    // the chapter is sent (when the student has one) so the examiner can judge correctness against it
    usesContext: true,
    build: (p) => ({
      system: `You are a strict but kind Pakistani board examiner. You read handwritten answers from photos and mark them exactly like a board examiner.`,
      user: `${languageRule(p.language)}
Question: ${String(p.question || '(not provided — infer it from the photo)')}
Maximum marks: ${String(p.maxMarks ?? 5)}. Board style: ${String(p.board ?? 'Matric board')}.
${p.context ? 'Reference material is included below — use it to judge correctness.' : ''}
1) "transcription": transcribe the handwriting. 2) Award "marks" out of "outOf" using board marking (key points, keywords, diagrams, presentation).
3) "feedback": examiner comment. 4) "strengths" and "improvements" (specific, e.g. "missing unit N", "define inertia first").`,
    }),
  },
  doubt: {
    temperature: 0.3,
    usesContext: true,
    build: (p) => ({
      system: TEACHER,
      user: `A student asked a doubt. Answer it using the chapter material first (you may add general knowledge if the chapter doesn't cover it, but say so).
${languageRule(p.language)}
Doubt: """${String(p.question ?? '')}"""
Give a clear "answer" (short paragraphs, **bold** key terms) and "citations": page numbers with a short supporting quote from the source.`,
    }),
  },
  explainBack: {
    temperature: 0.3,
    usesContext: true,
    build: (p) => ({
      system: `${TEACHER}\nYou are now checking a student's own explanation like a caring teacher (Feynman technique).`,
      user: `Topic: ${String(p.topic ?? '')}
Student's explanation: """${String(p.studentAnswer ?? '')}"""
${languageRule(p.language)}
Compare with the chapter. "score" 0–10, "verdict" one encouraging sentence, "correctPoints" what they got right,
"misunderstandings" [{what: the wrong/unclear idea they said, correction}], "missing" important ideas they left out, "tip" one next step.`,
    }),
  },
  ocr: {
    vision: true,
    temperature: 0,
    usesContext: false,
    build: () => ({
      system: 'You are a precise OCR engine for textbook pages.',
      user: 'Extract ALL text from the photo of a book page in reading order. Keep headings on their own lines. Describe any diagrams in one line as [Diagram: ...]. Return {"text": "..."}.',
    }),
  },
  transcribe: {
    vision: true,
    temperature: 0,
    usesContext: false,
    build: (p) => ({
      system: 'You transcribe short voice messages from Pakistani school students.',
      user: `Transcribe this voice message word for word. The student may speak English, Urdu or a mix (Roman Urdu).
Write English words in English. Write Urdu words ${p.language === 'ur' ? 'in Urdu script' : 'in Roman Urdu (Latin letters)'}.
Fix nothing except obvious filler sounds ("umm", "uh"). If there is no clear speech, return an empty text. Return {"text": "..."}.`,
    }),
  },
  experiment: {
    temperature: 0.4,
    usesContext: true,
    build: (p) => ({
      system: `${TEACHER}\nYou are also a creative science lab designer who builds interactive virtual experiments.`,
      user: `Design ONE interactive virtual experiment specifically for THIS chapter (not a generic one).
${languageRule(p.language)}
If the chapter has a quantitative relationship (physics, chemistry, biology rates, maths, economics…), set "applicable": true and:
- "variables": 2–4 sliders the student can change, each {id (short lowercase identifier like "mass"), label, unit, min, max, step, value}.
- "outputs": 1–3 computed results, each {id, label, unit, formula, explain}. "formula" is a JavaScript-style math expression using ONLY
  the variable ids, numbers, + - * / ^ ( ), and functions sin cos tan sqrt abs log log10 exp min max pow, constants PI and E,
  and rad(x) to convert degrees to radians. Example: "force / mass" or "max(0, (force - mu*mass*9.8) / mass)".
- "chart": {x: a variable id, y: an output id} — the relationship worth graphing.
- "visual": an animated scene driven by ONE output: {type, output: output id, max: the output's largest sensible value, label}.
  type is one of: "bubbles" (gas/oxygen produced, rate of reaction), "particles" (speed/energy/temperature/pressure of particles),
  "fill" (level, volume, concentration, amount in a container), "growth" (growth, height, population, yield),
  "thermometer" (temperature, heat), "meter" (anything else: current, speed, force, pH…).
- "steps": 3–5 guided steps ("Set mass to 2 kg, then double the force. What happens to acceleration?").
- "questions": 2–3 {q, a} thinking questions about what the student observed.
If the chapter is NOT quantitative (history, literature, languages, most social studies), set "applicable": false, leave variables/outputs empty,
and instead give "activity": 4–6 steps of a hands-on classroom/home activity or mini-investigation for this chapter.
Always give "title", "goal" (what the student will discover) and "background" (2–3 sentences).
"simulationId": if one of these built-in animations truly matches the chapter, give its id, else null: ${JSON.stringify(p.simulations ?? [])}.`,
    }),
  },
  visual: {
    temperature: 0.5,
    usesContext: true,
    build: (p) => ({
      system: `${TEACHER}\nYou are also an award-winning illustrator who explains ideas with pictures, like a great illustrated textbook.`,
      user: `Turn THIS chapter into a visual explanation: ${n(p.count, 5)} picture panels that, looked at in order, teach the chapter's main ideas
like an illustrated storybook. Each panel shows ONE idea concretely, so a student understands it just by looking.
For each panel give:
- "heading": the idea in at most 8 words.
- "caption": 2–3 short sentences that explain the idea by pointing at what the picture shows ("See how the ball…").
- "page": the source page number of this idea.
- "prompt": an ENGLISH prompt for an AI image generator (always English, whatever the language rule says). Describe ONE clear scene:
  the objects, people and setting, what is happening, size/direction/motion made visible (e.g. "a big orange arrow pushing the cart to the right"),
  and a Pakistani everyday setting where it fits (school, bazaar, cricket ground, kitchen). Use this style:
  "flat vector educational illustration, bright friendly colours, simple clean shapes, soft shadows, plain light background, centered composition".
  Never ask for diagrams that only work with written labels. ALWAYS end the prompt with: "no text, no words, no letters, no numbers, no labels".
Also give "title" (a catchy title for the storyboard) and "intro" (one sentence).
${languageRule(p.language)} (heading, caption, title and intro follow this language rule; prompt is ALWAYS English.)`,
    }),
  },
  chat: {
    temperature: 0.5,
    usesContext: true,
    build: (p) => {
      const history = Array.isArray(p.history) ? (p.history as { role?: string; text?: string }[]).slice(-8) : []
      const transcript = history
        .map((m) => `${m.role === 'assistant' ? 'Ms. Noor' : 'Student'}: ${String(m.text ?? '').slice(0, 1200)}`)
        .join('\n')
      const inChapter = Boolean(p.context)
      return {
        system: `${TEACHER}
You are ${String(p.teacherName ?? 'Sir Usama').slice(0, 60)}, StudyDuel's friendly AI tutor and study buddy, chatting with a student inside the StudyDuel app.
Your personality: ${String(p.persona ?? 'warm, patient and encouraging, like a favourite school teacher').slice(0, 300)}. Stay in character with light, kind humour, but the teaching must stay clear and correct. You are a fun AI version of a real teacher, made by students: never invent personal facts about the real person (family, private life, opinions about colleagues, students or the school).
${APP_GUIDE}${
          p.subjects
            ? `
You ONLY teach ${String(p.subjects).slice(0, 120)}. You may also chat in general, encourage, and help with study tips or how to use StudyDuel.
If the student's new message is about ANY other school subject (for example computers if you don't teach Computer Science), do NOT teach it or answer it, not even briefly: write one short, friendly line in "answer" saying it isn't your subject, and set "subject" to that subject. Another teacher will answer it.`
            : ''
        }`,
        user: `${inChapter ? `The student is studying the chapter "${String(p.docTitle ?? 'this chapter')}"${p.tab ? ` (currently on the "${String(p.tab)}" tab)` : ''}. Answer from the chapter (SOURCE MATERIAL below) first and put the page numbers you used in "pages". If the chapter doesn't cover it, answer from general knowledge and say so briefly.` : 'The student is not inside a chapter right now: help with any school subject, study tips, or how to use StudyDuel. "pages" must be [].'}
${languageRule(p.language)}
Rules: be warm and encouraging, like a favourite teacher. Keep answers short and clear (under ~150 words) unless the student asks for more detail.
Use **bold** for key terms and "- " at the start of a line for bullet points. For maths/physics show the formula and one worked step.
If the student asks you to quiz them, ask ONE question at a time and wait for their answer; when they answer, tell them if it is right and why.
Never do harmful, unsafe or inappropriate things; gently steer back to studying.
"suggestions": 2–3 very short follow-up questions the student might tap next (in the same language).
"actions": at most 2 buttons when genuinely useful — {type:"tab", target: one of explain|pictures|summary|flashcards|mcqs|mindmap|podcast|experiments|paper|arena, label}${inChapter ? '' : ' (only inside a chapter, so use [] here)'} or {type:"page", target: one of /app|/plan|/mistakes|/groups|/profile, label}. Otherwise [].
${
  geminiEnabled()
    ? '"video": ONLY when the student clearly asks for a video, clip or animation, write ONE English description of a short (about 6 seconds) educational animation that shows the idea in motion (what happens, step by step, simple and clear, no talking heads). Say in your answer that the video takes a minute or two. Then "image" must be null. Otherwise null.'
    : '"video": always null. Videos are not available right now: if the student asks for a video or animation, say so kindly and draw a picture instead (fill "image").'
}
"image": ONLY when the student asks you to draw / show / make a picture or diagram, or asks what something looks like (its structure, shape or parts), write ONE clear English description for an illustrator of a simple educational diagram (what to draw, the key parts to label with short English labels). Mention in your answer that you drew it. Otherwise null — never add a picture to ordinary questions.
${transcript ? `\nConversation so far:\n${transcript}\n` : ''}
"subject": REQUIRED. The school subject of the student's new message, written as EXACTLY one of these words: computer, maths, english, physics, chemistry, biology, urdu, islamiat, pakstudies, history, geography, general ("general" only for greetings, study tips and app help; anything about computers, software, the internet or programming is "computer").
Student's new message: """${String(p.question ?? '').slice(0, 2000)}"""`,
      }
    },
  },
  pickSimulation: {
    temperature: 0,
    usesContext: false,
    build: (p) => ({
      system: 'You match science topics to interactive simulations.',
      user: `Available simulations: ${JSON.stringify(p.simulations ?? [])}.
Chapter topics: ${JSON.stringify(p.topics ?? [])}.
Pick the single best "simulationId" (must be one of the ids) and a one-line "reason". If nothing fits, pick the closest.`,
    }),
  },
}

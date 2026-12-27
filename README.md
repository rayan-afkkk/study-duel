# StudyDuel ⚔️📚

An AI study platform in the spirit of NotebookLM, built for Pakistani students (Matric, FSc, O-Levels). It adds group study, live battles between friends, and in-app video calls with screen sharing. Groups hold up to 10 members, and students can pick one of 10 colour themes (each with light and dark versions).

Drop in a chapter (PDF, photos of book pages, or pasted notes) and StudyDuel turns it into a complete study kit:

- Simple explanations with diagrams and **Page X** citations
- Summaries, flashcards and timed MCQ tests
- A mind map, a two-host podcast and interactive experiments
- Board-pattern guess papers and a study plan
- A boss battle, explain-it-back, handwriting grading and a voice quiz

Content is available in **English, Urdu or Roman Urdu**.

> **Demo safety:** click **Load demo data** (Home, Account, or the landing page). It loads a full sample chapter ("Force & Motion") with every AI result pre-generated. The whole study experience then works with **no internet and no API keys**.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| UI | React 19, Vite, TypeScript, Tailwind CSS, shadcn/ui (Radix), Framer Motion |
| Routing | React Router |
| Local data | IndexedDB via **Dexie.js**: documents, chunks, AI cache, flashcards (SM-2), attempts, mistakes, plans, XP |
| Cloud | **Firebase** only for Google Auth and Firestore (groups, members, battles, doubts, focus room, call signaling) |
| AI | Vercel serverless function `/api/ai`: Gemini → Groq → optional OpenAI-compatible provider, with multi-key fallback and zod validation |
| Docs | pdf.js (in-browser extraction and page rendering) |
| Media | WebRTC mesh calls (voice, camera video, `getDisplayMedia` screen share); Web Speech API for TTS and STT; WebAudio sound effects |
| Visuals | Mermaid (diagrams), React Flow (mind map), Recharts (charts), canvas simulations |

---

## 1. Run locally

```bash
npm install
cp .env.example .env      # then fill in the keys (see below)
npm run dev               # http://localhost:5173
```

`npm run dev` also serves **`/api/ai`**. A small Vite middleware runs the exact same code as the Vercel function, so you don't need the Vercel CLI. Keys in `.env` are only read on the server side.

Other scripts: `npm run build` (typecheck + production build), `npm run preview`.

> With no keys at all, the app still runs. The demo chapter works fully, and new uploads show a friendly "add your keys" error with a retry button.

---

## 2. AI keys (server-side only)

All AI calls go through **one** endpoint, `POST /api/ai` with `{ task, payload }`. The browser never sees a key.

| Variable | What |
| --- | --- |
| `GEMINI_ENABLED` | **Gemini is OFF unless this is `true`.** While off, everything runs on Groq: text tasks and chat (with live typing), photos and handwriting via Groq's Llama 4 vision models (`GROQ_VISION_MODELS`), voice messages via Groq Whisper (`GROQ_TRANSCRIBE_MODEL`, default `whisper-large-v3-turbo`). Pictures use Cloudflare or the free browser fallback; teacher videos are switched off |
| `GEMINI_API_KEYS` | Primary provider. Comma-separated keys from <https://aistudio.google.com/apikey>. Also used for **vision** (book-page OCR and handwriting grading). |
| `GEMINI_MODELS` | Optional model fallback list, default `gemini-flash-latest,gemini-flash-lite-latest,gemini-3.5-flash` (the `-latest` aliases never retire) |
| `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKENS` | **Pictures** tab, second choice (after Gemini). Cloudflare Workers AI (FLUX.1 schnell, then SDXL Lightning), free 10,000 neurons/day per account. Create a token with the *Workers AI* permission. More accounts: `CLOUDFLARE_ACCOUNTS=acct:token,acct:token`. Optional `CLOUDFLARE_IMAGE_MODELS`. |
| `GEMINI_IMAGE_MODELS` | **Pictures** tab and the chat teacher's drawings, **first choice**. Uses `GEMINI_API_KEYS` (needs a billing-enabled key; free keys are skipped automatically); default `gemini-nano-banana-2.1,gemini-3.1-flash-lite-image,gemini-3.1-flash-image,gemini-2.5-flash-image` (about $0.034 a picture; a model that doesn't exist on your key is skipped). Then Cloudflare, and if nothing on the server works the browser falls back to the free, keyless [Pollinations](https://pollinations.ai) API. |
| `IMAGE_PROVIDER_ORDER` | Optional, default `gemini,cloudflare`. Use `cloudflare,gemini` to try Cloudflare's free quota first |
| `GEMINI_VIDEO_MODELS` | Teacher videos (needs a billing-enabled `GEMINI_API_KEYS` key). Default `veo-3.1-lite-generate-preview,gemini-omni-1.2-flash,gemini-omni-1.1-flash,veo-3.1-fast-generate-preview`: Veo 3.1 Lite is cheapest (about $0.05 a second at 720p); a model Google has shut down is skipped automatically |
| `VIDEO_SECONDS` / `VIDEO_RESOLUTION` | Optional, default `6` seconds (3–10) and `720p` (`360p`, `720p`, `1080p`). Longer / sharper videos cost more |
| `GROQ_API_KEYS` | Secondary provider. Comma-separated keys from <https://console.groq.com/keys> |
| `GROQ_MODELS` | Optional, default `openai/gpt-oss-120b,llama-3.3-70b-versatile` |
| `EXTRA_PROVIDER_BASE_URL` | Optional third provider: any OpenAI-compatible API (freellmapi, OpenRouter, Together…), e.g. `https://openrouter.ai/api/v1` |
| `EXTRA_PROVIDER_API_KEYS` | Comma-separated keys for it |
| `EXTRA_PROVIDER_MODELS` | Model name(s) for it, comma-separated |
| `EXTRA_PROVIDER_NAME` | Optional label for logs (e.g. `cerebras`) |
| `EXTRA_PROVIDER_JSON_MODE` | `false` if that API rejects `response_format: json_object` |
| `AI_TIMEOUT_MS` | Per-attempt timeout (default 60000 for long outputs like explanations and papers, 35000 for short ones) |
| `AI_TOTAL_BUDGET_MS` | Time limit for one request across all providers (default 120000; the function may run 300 s, set in `vercel.json`) |
| `ALLOWED_ORIGINS` | CORS for `/api/ai` (default `*`) |
| `ELEVENLABS_API_KEY` | Optional **natural voices** (ElevenLabs) for read-aloud, chat, podcast and voice quiz. Without it, or when its quota runs out, the app uses the browser's voice. Free plan: 10,000 credits a month (about 20,000 characters with the default fast model) |
| `ELEVENLABS_VOICE_F` / `ELEVENLABS_VOICE_M` | Optional voice IDs for the female / male voice (default Sarah / George), used by the podcast (Ayesha / Bilal) and as the backup when a teacher's own voice isn't available. Each teacher has their own ElevenLabs voice (`voiceId` in `src/lib/teachers.ts`) |
| `ELEVENLABS_MODEL` | Optional, default `eleven_flash_v2_5` (fastest, cheapest). Urdu-script text always uses the browser voice |

**Speed:** every task except answer keys and marking (`mcqs`, `grade`, `explainBack`, `guessPaper`, `doubt`) tries the fast *lite* model first, with thinking switched off; the main model stays as the backup. Chat sends only the chapter pages that match the question (about 14,000 characters), not the whole book.

**How the fallback works** (`api/_lib/runner.ts`):

1. Providers are tried in order: Gemini, then Groq, then the extra provider (only those with keys).
2. Each provider can have several **models**, and each model is tried with every key:
   - **Key problems** (429 rate limit / quota / 401-403) → next key.
   - **Model problems** (503 overloaded, 404 model retired, 5xx, timeout) → other keys won't help, so jump to the next model or provider.
   - A key that just hit a 429 is tried last for the next 60 s.
3. Every attempt is logged, showing only the last 4 characters of the key: `[ai] ✗ gemini key …a1b2 → HTTP 429`.
4. Structured tasks ask for JSON. The JSON schema (generated from zod) goes in the prompt, and the reply is validated with **zod**. If it's invalid, the whole chain is retried **once** with the validation error attached.
5. Responses share one envelope: `{ ok: true, task, provider, model, data, ms }` or `{ ok: false, error, attempts }`.

Tasks: `explain`, `summary`, `flashcards`, `mcqs`, `guessPaper`, `studyPlan`, `mindmap`, `podcast`, `grade` (vision), `doubt`, `explainBack`, `ocr` (vision), `pickSimulation`.

Every result is cached in IndexedDB (`aiCache`), keyed by task, document and settings (language, difficulty, mode, board…). The same content is never generated twice, and switching back to a previous language is instant.

---

## 3. Firebase setup (auth + group features)

1. Go to <https://console.firebase.google.com> and click **Add project** (Analytics isn't needed).
2. Under **Build → Authentication → Get started → Sign-in method**, enable **Google**.
3. Under **Authentication → Settings → Authorized domains**, make sure `localhost` is listed. Later, add your Vercel domain (e.g. `studyduel.vercel.app`).
4. Under **Build → Firestore Database → Create database**, pick **production mode** and a region close to you (e.g. `asia-south1`).
5. Publish the security rules in `firestore.rules`, either way:
   - **Console:** Firestore → **Rules** tab → paste the file → **Publish**.
   - **CLI:** `npx firebase-tools login && npx firebase-tools deploy --only firestore:rules --project <your-project-id>`
6. Go to **Project settings (⚙) → General → Your apps → Web app (</>)**, register an app and copy the config into `.env`:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

(Firebase web config is public by design. The security rules are what protect the data.)

No composite indexes are needed; all queries use single-field indexes.

### Test groups without a Firebase project (emulators)

```bash
npx firebase-tools emulators:start --only auth,firestore --project demo-studyduel   # needs Java
VITE_FIREBASE_EMULATORS=true npm run dev
```

In emulator mode the sign-in card offers a **"sign in as test user"** box. Open two browser windows (or a phone on your LAN) to try groups, battles and calls.

### Security rules summary (`firestore.rules`)

- Only members of a group (`groups/{gid}.memberIds`) can read or write anything under that group.
- Joining: a non-member may add **only themselves**, and only if the group has fewer than **3** members. Invite codes resolve via `invites/{code}`; you can fetch a single code but not list them.
- Leaving: a member may remove only themselves. Ownership may pass to a remaining member, and the last member can delete the group.
- Each user writes only their own member profile, battle answers, call-participant doc and signals (`from == me`). Doubts are edited only by their author.
- The rules are covered by 36 emulator tests (join/leave, 3-member cap, spoofing attempts, outsider access).

---

## 4. Deploy to Vercel

1. Push the repo to GitHub, then on <https://vercel.com/new> import it. Vercel detects **Vite**: build `npm run build`, output `dist`.
2. Under **Settings → Environment Variables**, add every variable from `.env.example`. The `GEMINI_*`, `GROQ_*` and `EXTRA_*` ones must **not** have a `VITE_` prefix.
3. Deploy. `api/ai.ts` becomes the serverless function (up to 300 s with Fluid compute, set in `vercel.json`). All other routes rewrite to the SPA.
4. Add your `*.vercel.app` domain to Firebase **Authorized domains**.

### Importing into Lovable

The stack is standard Vite + React + TS + Tailwind + shadcn/ui (`components.json` included), so Lovable can import it directly. Lovable doesn't run the `/api` folder, so:

1. Deploy the repo to Vercel once (above).
2. In Lovable, set `VITE_API_BASE_URL=https://<your-app>.vercel.app`. The frontend will then call the Vercel `/api/ai`. Optionally restrict `ALLOWED_ORIGINS` on Vercel to your Lovable domain.

---

## 5. Voice calls & TURN

Calls use a WebRTC **mesh** (up to 8 people, one peer connection per pair). Each connection is set up once with fixed lanes (audio, camera, screen), so turning the camera or screen share on and off only swaps the picture (`replaceTrack`) and never renegotiates. Only the peer with the smaller uid makes offers; the other asks with a `please-offer` signal, so offers can never cross. Video quality (bitrate, resolution, frame rate) adapts to the number of people, VP9 is preferred, and a watchdog re-offers if a connection never starts.

Groups hold up to 10 members (`MAX_MEMBERS` in `lib/groups.ts` and the `memberIds.size() <= 10` rule in `firestore.rules` — publish the rules after changing them).

- **Signaling** lives in `groups/{gid}/calls/live/{participants,signals}`. Each join uses a fresh session id, so stale signals are ignored.
- **Cleanup:** each user's signals are deleted when they leave, crashed participants are pruned by heartbeat, and the last person out deletes the call.
- **ICE servers:** Google + Cloudflare STUN are always included. When friends are on different networks (mobile data vs Wi-Fi, strict school Wi-Fi) a **TURN relay** is needed, or the call connects but nobody hears anything. Easiest free option — **Cloudflare TURN** (1,000 GB/month free): Cloudflare dashboard → *Realtime* → *TURN Server* → create a key, then add these **server-side** Vercel env vars:

```
CLOUDFLARE_TURN_KEY_ID=...
CLOUDFLARE_TURN_KEY_API_TOKEN=...
```

`/api/turn` then hands each caller short-lived TURN credentials. Any other TURN server works too (`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` server-side, or the build-time `VITE_TURN_URLS` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL`). If the phone blocks call audio until a tap, the call panel shows **Tap to hear your friends**.

The call UI is a floating, draggable, minimisable panel mounted at the app root, so you can keep studying and switching pages during a call. The **Calls** tab opens the same call full screen (Zoom style); **Keep studying** drops back to the floating panel.

---

## Feature map

| # | Feature | Where |
| --- | --- | --- |
| 1 | Upload PDF / text / photos (camera capture) → per-page chunks | `components/UploadDialog.tsx`, `lib/ingest.ts`, `lib/pdf.ts` |
| 2 | Topic-by-topic explanation with Mermaid diagrams and charts | `features/ExplanationTab.tsx` |
| 3 | "Page X" citation → exact page (pdf.js / photo / text) | `components/DocViewer.tsx` |
| 4 | One-page summary | `features/SummaryTab.tsx` |
| 5 | Read aloud with sentence highlight, play/pause, speed | `hooks/useReadAloud.ts`, `lib/speech.ts` |
| 6 | Flashcards with flip + SM-2 (Again/Hard/Easy) | `features/FlashcardsTab.tsx`, `lib/sm2.ts` |
| 7 | Timed MCQ test with explanations | `features/McqTab.tsx` |
| 8 | Easy/Medium/Hard + SLO vs Concept mode | `components/StudySettings.tsx` |
| 9 | Mistake notebook + revise mode | `pages/Mistakes.tsx` |
| 10 | Guess paper (Sindh, Federal, O-Levels, Custom) + print/PDF | `features/GuessPaperTab.tsx` |
| 11 | Day-by-day study plan (AI, with offline fallback) | `pages/StudyPlan.tsx`, `lib/localPlan.ts` |
| 12 | Exam readiness gauge | `lib/progress.ts → readiness()`, `components/Gauge.tsx` |
| 13 | English / Urdu / Roman Urdu | `lib/settings.ts`, prompt rules in `api/_lib/tasks.ts` |
| 14 | Podcast (2 hosts, 2 voices, animated bubbles) | `features/PodcastTab.tsx` |
| 15 | Animated teacher avatar | `components/TeacherAvatar.tsx` |
| 16 | Interactive mind map | `features/MindMapTab.tsx` |
| 17 | Experiment simulations (AI picks one) | `src/sims/*`, `features/ExperimentsTab.tsx` |
| 18 | Boss battle | `features/arena/BossBattle.tsx` |
| 19 | Explain-it-back (typed or spoken) | `features/arena/ExplainBack.tsx` |
| 20 | Handwriting grading (Gemini vision) | `features/arena/HandwritingGrade.tsx` |
| 21 | Voice quiz | `features/arena/VoiceQuiz.tsx` |
| 22 | Google sign-in | `lib/firebase.ts` |
| 23 | Groups (6-digit code / QR, max 3) + shared material | `pages/Groups.tsx`, `pages/GroupDetail.tsx`, `lib/groups.ts` |
| 24 | Live Kahoot-style battle | `pages/LiveBattle.tsx`, `features/group/BattleLauncher.tsx` |
| 25 | Leaderboard, XP, streaks, badges | `features/group/Leaderboard.tsx`, `lib/progress.ts` |
| 26 | Doubt board (AI answers first, with citations) | `features/group/DoubtBoard.tsx` |
| 27 | Focus room (shared Pomodoro) | `features/group/FocusRoom.tsx` |
| 28 | Weekly report card | `features/group/ReportCard.tsx` |
| 29–33 | Voice + video call, screen share, Firestore signaling, STUN/TURN, floating panel | `lib/call/CallManager.ts`, `components/call/*` |
| 34 | Pictures: chapter explained as an illustrated storyboard (Cloudflare → Gemini → Pollinations) | `features/VisualTab.tsx`, `api/image.ts`, `lib/images.ts` |
| 35 | Group chat (real-time, typing indicator, unread badge) | `features/group/GroupChat.tsx` |
| 36 | **Ask Ms. Noor** — AI tutor chatbot on every page: answers from the open chapter with "Page X" citations, general tutor + app guide elsewhere, follow-up suggestions, buttons that open the right tool, voice input + read aloud, history saved per chapter | `features/chat/ChatBot.tsx`, `lib/chat.ts`, `chat` task in `api/_lib/tasks.ts` |
| 37 | **Calls tab** — Zoom-style call screen: gallery / speaker view, screen-share stage, participants list, in-call chat (the group's chat), emoji reactions, raise hand, call timer, full screen; lobby shows which groups are live, with a camera + mic check | `pages/CallsPage.tsx` |
| 38 | **Teacher tab** — full-page chat with your teacher, plus a picker of our school's own teachers as friendly AI tutors (Sir Usama Aqeel "The GOAT", Sir Kaleemullah, Sir Farhan, Sir Umer), each with a cartoon face, voice, level and personality. The AI is told never to invent personal facts about the real people. The chosen teacher is used in chat everywhere; explanations and quizzes are unchanged | `pages/TeacherPage.tsx`, `lib/teachers.ts`, `components/TeacherFace.tsx` |
| 39 | **Natural voices** (ElevenLabs) through `/api/tts`: the key stays on the server, the next sentence is fetched while the current one plays, and any failure falls back to the browser voice | `api/tts.ts`, `api/_lib/tts.ts`, `lib/cloudVoice.ts`, `lib/speech.ts` |
| 40 | **Streaming chat**: `/api/ai-stream` sends the chat answer while Gemini writes it (first words in about a second); falls back to the normal call if streaming fails | `api/ai-stream.ts`, `runAiStream` in `api/_lib/runner.ts`, `callAiStream` in `lib/aiClient.ts` |
| 41 | **Voice messages**: the mic records a small WAV and the `transcribe` AI task writes it out (English, Urdu, Roman Urdu), then sends it. Works on every browser, iPhone included | `components/MicButton.tsx`, `lib/recorder.ts` |
| 42 | **Teacher drawings in chat**: ask "draw…" / "show me a diagram…" and the teacher answers with a labelled picture (Gemini image model), saved on the device | `features/chat/ChatPicture.tsx`, `image` field of the `chat` task |
| 43 | **Teacher videos in chat**: ask for a "video" / "animation" and the teacher makes a short clip with Veo 3.1 Lite or Gemini Omni (`/api/video`: start → check every 8 s → download in pieces). The job is saved on the device, so closing the chat or reloading doesn't lose it; finished videos are saved too | `api/video.ts`, `api/_lib/video.ts`, `lib/videos.ts`, `features/chat/ChatVideo.tsx` |
| 44 | **Each teacher teaches only their subject**: a quick word check (and the AI's own check) spots the subject of every question and hands it to the right teacher with a notification; subjects no teacher covers get a polite "not my subject" | `lib/subjects.ts`, `send` in `features/chat/ChatBot.tsx`, `subject` field of the `chat` task |

## Project structure

```
api/ai.ts                 Vercel function (CORS + handler)
api/_lib/                 providers.ts (Gemini/Groq/OpenAI-compatible), tasks.ts (prompts), runner.ts (fallback + zod)
shared/schemas.ts         zod schemas + types shared by API and frontend
src/lib/                  db (Dexie), aiClient, ingest, pdf, sm2, speech, sfx, progress, groups, firebase, call/
src/features/             workspace tabs, arena modes, group features
src/pages/                Landing, Dashboard, Workspace, StudyPlan, Mistakes, Groups, GroupDetail, LiveBattle, Join, Profile
src/sims/                 canvas simulations (incline, pendulum, projectile, circuit, waves)
firestore.rules           security rules;  firebase.json  rules + emulator config
```

---

## Decisions & defaults (chosen where the brief left room)

- **Design:** black canvas, warm charcoal cards, cream text, coral and gold accents. Headings use *Instrument Serif*, body text uses *DM Sans* (Urdu uses *Noto Nastaliq Urdu*). The layout is laptop-first (sidebar), with a bottom tab bar on phones. Dark mode is the default; System/Light/Dark is under Account.
- **Workspace tabs:** Explanation, Pictures, Summary, Flashcards, MCQs, Mind Map, Podcast, Experiments, Guess Paper, plus an **Arena** tab that holds Boss battle, Explain-back, Handwriting grading and Voice quiz. **Ask Ms. Noor** (the chatbot) floats on every app page.
- **Diagrams:** Mermaid inside explanations; **React Flow** for the interactive mind map (radial auto-layout, no extra layout library).
- **Chunking:** one or more ~1.8k-character chunks per page, each tagged with its page number. Pasted text is split into pseudo-pages of about 2.5k characters so citations still work. Scanned PDFs without a text layer are rendered page by page and read with Gemini vision (up to 30 pages); photos are read the same way (one photo = one page), each page retried on a busy moment.
- **Context limits:** Gemini receives up to ~120k characters of the chapter; Groq and the extra provider get ~24k (head plus tail, to respect free-tier token limits).
- **Readiness score:** a recency-weighted quiz accuracy (60%), flashcard retention × coverage (25%) and practice volume (15%), clamped to 5–99%.
- **Live battle:** each device times questions from when *it* received them (avoids clock skew between phones). Points are `500 + 500 × time left`. The host device drives the state machine; every other device is a backup that advances (via a Firestore transaction, so only once) if the host's phone locks or leaves. Joining a battle from a phone = scan the group QR (or enter the 6-digit code) → auto-join the group → jump into the running battle. Groups are capped at 3, so battles are too.
- **Shared material** stores up to ~700 KB of page text (Firestore's 1 MiB doc limit, measured in bytes so Urdu fits) plus up to 150 flashcards. Friends click **Study this** to copy it into their own local library.
- **Doubt board:** the AI answers from a chapter shared in the group, so page citations work for every member.
- **Weekly leaderboard:** each user's local stats (XP, accuracy, cards, focus minutes, badges) are mirrored to their member doc in every group they belong to, keyed by ISO week (resets Monday).
- **Urdu speech:** needs an `ur-PK` voice. Edge and Android include one; otherwise the closest voice is used. Roman Urdu is read with an `en-IN`/`hi-IN` voice. Speech recognition works best in Chrome/Edge.
- **Demo data** includes a small sample practice history (a few quizzes and 2 mistakes) so the readiness gauge and charts aren't empty on first open.
- **Known limits:** `/api/ai` is public (no auth or rate limit). For a public launch, add Firebase ID-token verification or a per-IP limit. Generated study plans for the demo use the AI when available and fall back to the offline planner otherwise.

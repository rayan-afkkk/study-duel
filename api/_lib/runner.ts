/**
 * Core of /api/ai: validates the request, builds the prompt, walks the provider/key chain with
 * fallback, parses + validates JSON with zod (one repair retry), and returns a common envelope.
 */
import { z } from 'zod'
import { SCHEMAS, TASKS, type AiRequest, type AiResponse, type AiTask } from '../../shared/schemas.js'
import { geminiEnabled, getProviders, groqTranscribe, maskKey, ProviderError, type Provider, type ProviderRequest } from './providers.js'
import { TASK_SPECS } from './tasks.js'

const MAX_CONTEXT_CHARS = 400_000

interface Attempt {
  provider: string
  key: string
  error: string
}

function schemaHint(task: AiTask): string {
  try {
    const json = z.toJSONSchema(SCHEMAS[task], { unrepresentable: 'any', io: 'input' })
    // drop noise that only costs tokens
    return JSON.stringify(json)
      .replace(/,?"(minimum|maximum)":-?9007199254740991/g, '')
      .replace(/"\$schema":"[^"]*",?/, '')
  } catch {
    return ''
  }
}

/**
 * LaTeX inside JSON strings is a classic model slip: "\\ce{H2O}" written as "\ce{H2O}" (an invalid escape)
 * or "\frac" read as a form feed + "rac". Double any backslash that starts a LaTeX command.
 */
export function fixLatexEscapes(json: string) {
  return json.replace(/(?<!\\)((?:\\\\)*)\\(?=[a-zA-Z]{2,}|[{}()\[\],;!% ])(?!u[0-9a-fA-F]{4})/g, (m, even) => `${even}\\\\`)
}

function parseLoose(t: string): unknown {
  try {
    return JSON.parse(t)
  } catch (e) {
    const fixed = fixLatexEscapes(t)
    if (fixed !== t) return JSON.parse(fixed)
    throw e
  }
}

export function extractJson(text: string): unknown {
  let t = text.trim()
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) t = fence[1].trim()
  try {
    return parseLoose(t)
  } catch {
    // fall back to the outermost {...}
    const start = t.indexOf('{')
    const end = t.lastIndexOf('}')
    if (start >= 0 && end > start) return parseLoose(t.slice(start, end + 1))
    throw new Error('Response was not valid JSON')
  }
}

/** Keep the beginning and end of very long documents so every provider fits its budget. */
function trimContext(ctx: string, budget: number) {
  if (ctx.length <= budget) return ctx
  const head = Math.floor(budget * 0.8)
  return `${ctx.slice(0, head)}\n\n[… middle of document trimmed for length …]\n\n${ctx.slice(-(budget - head))}`
}

const CAREFUL: AiTask[] = ['mcqs', 'grade', 'explainBack', 'guessPaper', 'doubt']
/** everything except answer keys and marking runs on the fast lite model first (the main model is the backup) */
const QUICK = (task: AiTask) => !CAREFUL.includes(task)

/** Long, structured answers (a full explanation, a paper) need more time than a one-page OCR or a short reply. */
const HEAVY: AiTask[] = ['explain', 'guessPaper', 'podcast', 'flashcards', 'mcqs', 'mindmap', 'summary', 'studyPlan', 'experiment', 'visual']
const timeoutMs = (task: AiTask) => Number(process.env.AI_TIMEOUT_MS) || (HEAVY.includes(task) ? 60_000 : 35_000)
/** Stay inside the serverless function's time limit (vercel.json maxDuration) across all attempts. */
const TOTAL_BUDGET_MS = Number(process.env.AI_TOTAL_BUDGET_MS) || 120_000

/** Keys that recently hit a rate limit are tried last for 60s (per warm serverless instance). */
const cooldown = new Map<string, number>()
const COOLDOWN_MS = 60_000
const orderKeys = (keys: string[]) => {
  const now = Date.now()
  const hot = keys.filter((k) => (cooldown.get(k) ?? 0) <= now)
  const cold = keys.filter((k) => (cooldown.get(k) ?? 0) > now)
  return [...hot, ...cold]
}

type Validator = (text: string) => { ok: true; data: unknown } | { ok: false; error: string }

/**
 * Walk providers → keys until one returns VALID data. If a model's answer doesn't match the schema it gets one
 * repair attempt (same model, told what was wrong); if that also fails we move on to the next model instead of
 * giving up.
 */
async function callWithFallback(
  task: AiTask,
  providers: Provider[],
  build: (p: Provider, repairNote?: string) => ProviderRequest,
  check: Validator,
  attempts: Attempt[],
  deadline = Date.now() + TOTAL_BUDGET_MS,
): Promise<{ data: unknown; provider: Provider }> {
  const callOnce = async (provider: Provider, key: string, req: ProviderRequest) => {
    const remaining = deadline - Date.now()
    if (remaining < 3_000) throw new Error('All AI providers failed (out of time)')
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), Math.min(timeoutMs(task), remaining))
    try {
      return await provider.call(key, req, ctrl.signal)
    } finally {
      clearTimeout(timer)
    }
  }
  const queue = [...providers]
  while (queue.length) {
    const provider = queue.shift()!
    providerLoop: for (const key of orderKeys(provider.keys)) {
      const started = Date.now()
      try {
        console.log(`[ai] → ${provider.name}/${provider.model} key ${maskKey(key)}`)
        let text = await callOnce(provider, key, build(provider))
        let v = check(text)
        if (!v.ok) {
          console.warn(`[ai] invalid JSON from ${provider.name}/${provider.model} (${v.error}); repairing once`)
          text = await callOnce(
            provider,
            key,
            build(provider, `IMPORTANT: your previous answer was rejected (${v.error}). Return ONLY valid JSON that exactly matches the schema.`),
          )
          v = check(text)
        }
        if (v.ok) {
          console.log(`[ai] ✓ ${provider.name} key ${maskKey(key)} in ${Date.now() - started}ms`)
          return { data: v.data, provider }
        }
        attempts.push({ provider: provider.name, key: maskKey(key), error: `invalid data: ${v.error}`.slice(0, 200) })
        break providerLoop // this model can't produce the format — try the next one
      } catch (e) {
        const err = e as Error
        if (/out of time/.test(err.message)) throw err
        const aborted = err.name === 'AbortError'
        const msg = aborted ? `timeout after ${timeoutMs(task)}ms` : err.message
        attempts.push({ provider: provider.name, key: maskKey(key), error: msg.slice(0, 200) })
        console.warn(`[ai] ✗ ${provider.name} key ${maskKey(key)} → ${msg.slice(0, 160)}`)
        if (e instanceof ProviderError && e.status === 429) cooldown.set(key, Date.now() + COOLDOWN_MS)
        // a timeout means this provider is slow right now: try a DIFFERENT provider next (e.g. Groq is very fast)
        // rather than another model of the same one with only a few seconds left
        if (aborted) {
          const others = queue.filter((p) => p.name !== provider.name)
          const same = queue.filter((p) => p.name === provider.name)
          queue.splice(0, queue.length, ...others, ...same)
        }
        // timeout / overloaded / model gone → another key won't help, go to the next model
        const retryable = !aborted && (!(e instanceof ProviderError) || e.retryable)
        if (!retryable) break
      }
    }
    console.warn(`[ai] ${provider.name}/${provider.model} exhausted, falling back`)
  }
  const invalid = attempts.length > 0 && attempts.every((a) => a.error.startsWith('invalid data'))
  throw new Error(invalid ? `AI returned invalid data (${attempts[attempts.length - 1].error.replace(/^invalid data: /, '')})` : 'All AI providers failed')
}

type Prepared =
  | { error: { status: number; body: AiResponse } }
  | {
      task: AiTask
      providers: Provider[]
      build: (p: Provider, repairNote?: string) => ProviderRequest
      schema: z.ZodTypeAny
      attempts: Attempt[]
      started: number
    }

/** Without Gemini, a voice message goes to Groq's Whisper speech-to-text instead of a chat model. */
async function transcribeWithoutGemini(body: unknown): Promise<{ status: number; body: AiResponse } | null> {
  const req = body as Partial<AiRequest>
  if (req?.task !== 'transcribe' || geminiEnabled()) return null
  const audio = (req.payload?.images ?? [])[0]
  if (!audio?.data) return { status: 400, body: { ok: false, task: 'transcribe', error: 'Bad request for transcribe: no audio' } }
  const started = Date.now()
  try {
    const text = await groqTranscribe(audio, AbortSignal.timeout(30_000))
    return { status: 200, body: { ok: true, task: 'transcribe', provider: 'groq', model: process.env.GROQ_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo', data: { text }, ms: Date.now() - started } }
  } catch (e) {
    return { status: 502, body: { ok: false, task: 'transcribe', error: (e as Error).message } }
  }
}

/** Gemini-only extras can't be offered while Gemini is off. */
function finish(task: AiTask, data: unknown) {
  if (task === 'chat' && !geminiEnabled() && data && typeof data === 'object') (data as { video?: unknown }).video = null
  return data
}

export async function runAiRequest(body: unknown): Promise<{ status: number; body: AiResponse }> {
  const voice = await transcribeWithoutGemini(body)
  if (voice) return voice
  const prep = prepare(body)
  if ('error' in prep) return prep.error
  const { task, providers, build, schema, attempts, started } = prep
  try {
    const { data, provider } = await callWithFallback(task, providers, build, (text) => validate(schema, text), attempts, started + TOTAL_BUDGET_MS)
    return {
      status: 200,
      body: { ok: true, task, provider: provider.name, model: provider.model, data: finish(task, data), ms: Date.now() - started },
    }
  } catch (e) {
    return { status: 502, body: { ok: false, task, error: (e as Error).message, attempts } }
  }
}

/** Pull the (partial) value of a JSON string field out of half-written JSON, e.g. the chat "answer" while it streams. */
export function partialJsonString(raw: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(raw)
  if (!m) return null
  let out = ''
  for (let i = m.index + m[0].length; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') return out
    if (c !== '\\') {
      out += c
      continue
    }
    const n = raw[i + 1]
    if (n === undefined) return out // escape cut in half: wait for more
    // LaTeX written with a single backslash (\frac, \theta): keep it as text. "\n" + a word is a new line, unless
    // the word is a LaTeX command that starts with n/t/r (\nu, \theta, \times, \rho…)
    const ahead = raw.slice(i + 1, i + 9)
    const latex = /^[a-zA-Z]{2}/.test(ahead) && !/^u[0-9a-fA-F]{4}/.test(ahead) && (!/^[ntr]/.test(ahead) || /^(nu|neq|nabla|not|ne\b|theta|times|text|tan|tau|to\b|rho|right|rangle)/.test(ahead))
    if (latex) {
      out += '\\'
      continue
    }
    if (n === 'u') {
      const hex = raw.slice(i + 2, i + 6)
      if (hex.length < 4) return out
      out += String.fromCharCode(parseInt(hex, 16))
      i += 5
      continue
    }
    out += ({ n: '\n', t: '\t', r: '', b: '', f: '', '"': '"', '\\': '\\', '/': '/' } as Record<string, string>)[n] ?? n
    i++
  }
  return out
}

/**
 * Same as runAiRequest, but while the first (streaming) model writes, `emit` receives {type:'delta', text} with the
 * growing text of `field` (e.g. the chat answer), so the student sees words straight away. Ends with
 * {type:'done', body} (the same envelope as /api/ai), or {type:'reset'} first if a half-shown answer had to be redone.
 */
export async function runAiStream(body: unknown, field: string, emit: (ev: Record<string, unknown>) => void): Promise<void> {
  const prep = prepare(body)
  if ('error' in prep) return emit({ type: 'done', status: prep.error.status, body: prep.error.body })
  const { task, providers, build, schema, attempts, started } = prep
  const first = providers.find((p) => p.stream)
  let shown = ''
  if (first?.stream) {
    for (const key of orderKeys(first.keys).slice(0, 2)) {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), timeoutMs(task))
      let raw = ''
      try {
        console.log(`[ai] ⇢ stream ${first.name}/${first.model} key ${maskKey(key)}`)
        const text = await first.stream(key, build(first), ctrl.signal, (piece) => {
          raw += piece
          const now = partialJsonString(raw, field)
          if (now && now.length > shown.length && now.startsWith(shown)) {
            emit({ type: 'delta', text: now.slice(shown.length) })
            shown = now
          }
        })
        const v = validate(schema, text)
        if (v.ok) {
          console.log(`[ai] ✓ stream ${first.name} key ${maskKey(key)} in ${Date.now() - started}ms`)
          return emit({ type: 'done', status: 200, body: { ok: true, task, provider: first.name, model: first.model, data: finish(task, v.data), ms: Date.now() - started } })
        }
        attempts.push({ provider: first.name, key: maskKey(key), error: `invalid data: ${v.error}`.slice(0, 200) })
        break
      } catch (e) {
        const err = e as Error
        attempts.push({ provider: first.name, key: maskKey(key), error: (err.name === 'AbortError' ? 'timeout' : err.message).slice(0, 200) })
        console.warn(`[ai] ✗ stream ${first.name} key ${maskKey(key)} → ${err.message.slice(0, 160)}`)
        if (e instanceof ProviderError && e.status === 429) cooldown.set(key, Date.now() + COOLDOWN_MS)
        if (shown || !(e instanceof ProviderError) || !e.retryable) break
      } finally {
        clearTimeout(timer)
      }
    }
  }
  // streaming didn't work out: the normal path (all models, repair retry), and replace anything half-shown
  if (shown) emit({ type: 'reset' })
  try {
    const { data, provider } = await callWithFallback(task, providers, build, (text) => validate(schema, text), attempts, started + TOTAL_BUDGET_MS)
    emit({ type: 'done', status: 200, body: { ok: true, task, provider: provider.name, model: provider.model, data: finish(task, data), ms: Date.now() - started } })
  } catch (e) {
    emit({ type: 'done', status: 502, body: { ok: false, task, error: (e as Error).message, attempts } })
  }
}

function prepare(body: unknown): Prepared {
  const req = body as Partial<AiRequest>
  if (!req || typeof req.task !== 'string' || !(TASKS as readonly string[]).includes(req.task)) {
    return { error: { status: 400, body: { ok: false, error: `Unknown task. Use one of: ${TASKS.join(', ')}` } } }
  }
  const task = req.task as AiTask
  const payload = (req.payload ?? {}) as AiRequest['payload']
  const spec = TASK_SPECS[task]
  const schema = SCHEMAS[task]

  let providers = getProviders()
  if (spec.vision) providers = providers.filter((p) => p.vision)
  // speed: tasks that don't need the strongest model try the fast "lite" model first (others stay as backup)
  if (QUICK(task)) providers = [...providers.filter((p) => /lite/i.test(p.model)), ...providers.filter((p) => !/lite/i.test(p.model))]
  if (!providers.length) {
    return {
      error: {
        status: 503,
        body: {
          ok: false,
          task,
          error: spec.vision
            ? 'No AI that can read pictures is configured (set GROQ_API_KEYS, or GEMINI_API_KEYS with GEMINI_ENABLED=true).'
            : 'No AI provider configured. Add GEMINI_API_KEYS / GROQ_API_KEYS to your environment.',
        },
      },
    }
  }

  let system: string
  let user: string
  try {
    ;({ system, user } = spec.build(payload))
  } catch (e) {
    return { error: { status: 400, body: { ok: false, task, error: `Bad request for ${task}: ${(e as Error).message}` } } }
  }
  const context = String(payload.context ?? '').slice(0, MAX_CONTEXT_CHARS)
  const hint = schemaHint(task)
  const images = spec.vision ? (payload.images ?? []).slice(0, 4) : undefined
  const attempts: Attempt[] = []
  const started = Date.now()

  const build = (p: Provider, repairNote = ''): ProviderRequest => ({
    system: `${system}\n\nReply with ONLY a JSON object (no markdown fences) that matches this JSON Schema:\n${hint}`,
    user: [
      user,
      repairNote,
      spec.usesContext && context ? `\n=== SOURCE MATERIAL ===\n${trimContext(context, p.contextBudget)}\n=== END ===` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    images,
    json: true,
    temperature: spec.temperature,
    // answers that must be right (quiz keys, marking) get a little thinking; everything else answers straight away
    thinking: CAREFUL.includes(task) ? 'low' : 'off',
  })

  return { task, providers, build, schema, attempts, started }
}

function validate(schema: z.ZodTypeAny, text: string): { ok: true; data: unknown } | { ok: false; error: string } {
  try {
    const json = extractJson(text)
    const res = schema.safeParse(json)
    if (res.success) return { ok: true, data: res.data }
    return { ok: false, error: res.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

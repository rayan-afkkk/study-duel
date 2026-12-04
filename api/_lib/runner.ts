/**
 * Core of /api/ai: validates the request, builds the prompt, walks the provider/key chain with
 * fallback, parses + validates JSON with zod (one repair retry), and returns a common envelope.
 */
import { z } from 'zod'
import { SCHEMAS, TASKS, type AiRequest, type AiResponse, type AiTask } from '../../shared/schemas.js'
import { getProviders, maskKey, ProviderError, type Provider, type ProviderRequest } from './providers.js'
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

/** quick tasks: summaries, maps, plans, page reading, podcast scripts, flashcards — the lite model answers 2–3× faster */
const QUICK: AiTask[] = ['summary', 'mindmap', 'studyPlan', 'ocr', 'pickSimulation', 'podcast', 'flashcards']
const CAREFUL: AiTask[] = ['mcqs', 'grade', 'explainBack', 'guessPaper', 'doubt']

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

export async function runAiRequest(body: unknown): Promise<{ status: number; body: AiResponse }> {
  const req = body as Partial<AiRequest>
  if (!req || typeof req.task !== 'string' || !(TASKS as readonly string[]).includes(req.task)) {
    return { status: 400, body: { ok: false, error: `Unknown task. Use one of: ${TASKS.join(', ')}` } }
  }
  const task = req.task as AiTask
  const payload = (req.payload ?? {}) as AiRequest['payload']
  const spec = TASK_SPECS[task]
  const schema = SCHEMAS[task]

  let providers = getProviders()
  if (spec.vision) providers = providers.filter((p) => p.vision)
  // speed: tasks that don't need the strongest model try the fast "lite" model first (others stay as backup)
  if (QUICK.includes(task)) providers = [...providers.filter((p) => /lite/i.test(p.model)), ...providers.filter((p) => !/lite/i.test(p.model))]
  if (!providers.length) {
    return {
      status: 503,
      body: {
        ok: false,
        task,
        error: spec.vision
          ? 'No vision-capable AI provider configured (set GEMINI_API_KEYS).'
          : 'No AI provider configured. Add GEMINI_API_KEYS / GROQ_API_KEYS to your environment.',
      },
    }
  }

  let system: string
  let user: string
  try {
    ;({ system, user } = spec.build(payload))
  } catch (e) {
    return { status: 400, body: { ok: false, task, error: `Bad request for ${task}: ${(e as Error).message}` } }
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

  try {
    const { data, provider } = await callWithFallback(task, providers, build, (text) => validate(schema, text), attempts, started + TOTAL_BUDGET_MS)
    return {
      status: 200,
      body: { ok: true, task, provider: provider.name, model: provider.model, data, ms: Date.now() - started },
    }
  } catch (e) {
    return { status: 502, body: { ok: false, task, error: (e as Error).message, attempts } }
  }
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

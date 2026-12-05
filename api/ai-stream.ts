/**
 * POST /api/ai-stream — like /api/ai, but answers as newline-delimited JSON while the model writes:
 * {"type":"delta","text":"…"} (more of the answer), {"type":"reset"} (start the answer over), and finally
 * {"type":"done","status":200,"body":{…same envelope as /api/ai…}}. Used by the chat so words appear at once.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runAiStream } from './_lib/runner.js'

/** Only tasks whose first field is shown as it streams. */
const STREAM_FIELD: Record<string, string> = { chat: 'answer' }

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const allowed = (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean)
  const origin = String(req.headers.origin ?? '')
  const allow = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : ''
  if (allow) res.setHeader('Access-Control-Allow-Origin', allow)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' })
  let body = req.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      body = null
    }
  }
  const field = STREAM_FIELD[String(body?.task)]
  if (!field) return res.status(400).json({ ok: false, error: 'This task does not stream' })
  res.status(200)
  res.setHeader('content-type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('X-Accel-Buffering', 'no')
  await runAiStream(body, field, (ev) => res.write(JSON.stringify(ev) + '\n'))
  res.end()
}

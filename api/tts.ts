/** GET /api/tts → { enabled }; POST /api/tts { text, voice: 'f' | 'm' } → audio/mpeg (ElevenLabs). */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runTts, ttsStatus } from './_lib/tts.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGINS?.split(',')[0]?.trim() || '*')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method === 'GET') {
    const s = ttsStatus()
    return res.status(s.status).json(s.body)
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' })
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body
  const r = await runTts(body)
  if (r.audio) {
    res.setHeader('content-type', 'audio/mpeg')
    return res.status(200).send(Buffer.from(r.audio))
  }
  return res.status(r.status).json(r.body)
}

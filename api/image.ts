/**
 * POST /api/image — generates one illustration for a "Picture it" storyboard panel.
 * Body: { prompt } → { ok, mimeType, data(base64), model } | { ok:false, error }
 * Uses the GEMINI_API_KEYS server env var; keys never reach the browser.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runImageRequest } from './_lib/image.js'

function cors(req: VercelRequest, res: VercelResponse) {
  const allowed = (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean)
  const origin = String(req.headers.origin ?? '')
  const allow = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : ''
  if (allow) res.setHeader('Access-Control-Allow-Origin', allow)
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(req, res)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  let body = req.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      body = null
    }
  }
  const result = await runImageRequest(body)
  return res.status(result.status).json(result.body)
}

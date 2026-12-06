/**
 * POST /api/video {prompt}            → { ok, job }               start a short video (Gemini Omni)
 * GET  /api/video?job=…               → { ok, state, parts }      running | done | failed
 * GET  /api/video?job=…&part=N        → video bytes (piece N)
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { startVideo, videoPart, videoStatus } from './_lib/video.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGINS?.split(',')[0]?.trim() || '*')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body
    const r = await startVideo(body)
    return res.status(r.status).json(r.body)
  }
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Method not allowed' })
  if (req.query.part !== undefined) {
    const r = await videoPart(req.query.job, req.query.part)
    if (r.bytes) {
      res.setHeader('content-type', r.mimeType ?? 'video/mp4')
      return res.status(200).send(r.bytes)
    }
    return res.status(r.status).json(r.body)
  }
  const r = await videoStatus(req.query.job)
  return res.status(r.status).json(r.body)
}

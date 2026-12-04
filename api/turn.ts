/** GET /api/turn — ICE servers (incl. TURN relay credentials when configured) for group voice calls. */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getIceServers } from './_lib/turn.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  const result = await getIceServers()
  return res.status(result.status).json(result.body)
}

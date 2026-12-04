/**
 * ICE servers for voice calls. STUN alone fails when friends are on different networks (mobile data / strict
 * Wi-Fi); a TURN relay fixes that. Supports Cloudflare's free TURN (1,000 GB/month) — set
 * CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_KEY_API_TOKEN — or any TURN server via TURN_URLS/USERNAME/CREDENTIAL.
 */
import { splitKeys } from './providers.js'

type IceServer = { urls: string | string[]; username?: string; credential?: string }

let cached: { servers: IceServer[]; until: number } | null = null
const TTL_S = 24 * 3600

export async function getIceServers(): Promise<{ status: number; body: { iceServers: IceServer[]; turn: boolean } }> {
  if (cached && cached.until > Date.now()) return { status: 200, body: { iceServers: cached.servers, turn: true } }
  const servers: IceServer[] = []

  const keyId = process.env.CLOUDFLARE_TURN_KEY_ID?.trim()
  const token = process.env.CLOUDFLARE_TURN_KEY_API_TOKEN?.trim()
  if (keyId && token) {
    try {
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: TTL_S }),
        signal: AbortSignal.timeout(6000),
      })
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: IceServer | IceServer[] }
        const list = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : []
        servers.push(...list)
      } else console.warn('[turn] Cloudflare TURN HTTP', res.status, (await res.text()).slice(0, 200))
    } catch (e) {
      console.warn('[turn] Cloudflare TURN failed:', (e as Error).message)
    }
  }

  const urls = splitKeys(process.env.TURN_URLS)
  if (urls.length) servers.push({ urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL })

  const turn = servers.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => u.startsWith('turn')))
  // keep a little under the credential lifetime so a call never starts with expired credentials
  if (turn) cached = { servers, until: Date.now() + (TTL_S - 3600) * 1000 }
  return { status: 200, body: { iceServers: servers, turn } }
}

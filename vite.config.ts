import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import type { IncomingMessage } from 'node:http'

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (c) => (data += c))
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

/**
 * Runs the same /api/ai and /api/image logic as the Vercel function inside the Vite dev server,
 * so `npm run dev` works without the Vercel CLI. Keys are read from .env on the server side only.
 */
function devApi(): Plugin {
  return {
    name: 'studyduel-dev-api',
    apply: 'serve',
    configureServer(server) {
      const route = (path: string, file: string, fn: string) =>
        server.middlewares.use(path, async (req, res) => {
          res.setHeader('content-type', 'application/json')
          if (req.method !== 'POST') {
            res.statusCode = 405
            res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }))
            return
          }
          try {
            const body = JSON.parse((await readBody(req)) || '{}')
            const mod = await server.ssrLoadModule(file)
            const result = await mod[fn](body)
            res.statusCode = result.status
            res.end(JSON.stringify(result.body))
          } catch (e) {
            res.statusCode = 500
            res.end(JSON.stringify({ ok: false, error: (e as Error).message }))
          }
        })
      route('/api/ai', '/api/_lib/runner.ts', 'runAiRequest')
      route('/api/image', '/api/_lib/image.ts', 'runImageRequest')
      server.middlewares.use('/api/ai-stream', async (req, res) => {
        try {
          const body = JSON.parse((await readBody(req)) || '{}')
          const mod = await server.ssrLoadModule('/api/_lib/runner.ts')
          res.statusCode = 200
          res.setHeader('content-type', 'application/x-ndjson; charset=utf-8')
          await mod.runAiStream(body, 'answer', (ev: unknown) => res.write(JSON.stringify(ev) + '\n'))
          res.end()
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ type: 'done', status: 500, body: { ok: false, error: (e as Error).message } }) + '\n')
        }
      })
      server.middlewares.use('/api/video', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/_lib/video.ts')
          const q = new URL(req.url ?? '', 'http://x').searchParams
          let r: { status: number; body?: unknown; bytes?: Buffer; mimeType?: string }
          if (req.method === 'POST') r = await mod.startVideo(JSON.parse((await readBody(req)) || '{}'))
          else if (q.has('part')) r = await mod.videoPart(q.get('job'), q.get('part'))
          else r = await mod.videoStatus(q.get('job'))
          res.statusCode = r.status
          if (r.bytes) {
            res.setHeader('content-type', r.mimeType ?? 'video/mp4')
            return res.end(r.bytes)
          }
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(r.body))
        } catch (e) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: (e as Error).message }))
        }
      })
      server.middlewares.use('/api/tts', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/_lib/tts.ts')
          if (req.method === 'GET') {
            const s = mod.ttsStatus()
            res.statusCode = s.status
            res.setHeader('content-type', 'application/json')
            return res.end(JSON.stringify(s.body))
          }
          const r = await mod.runTts(JSON.parse((await readBody(req)) || '{}'))
          res.statusCode = r.status
          if (r.audio) {
            res.setHeader('content-type', 'audio/mpeg')
            return res.end(Buffer.from(r.audio))
          }
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(r.body))
        } catch (e) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: (e as Error).message }))
        }
      })
      server.middlewares.use('/api/turn', async (_req, res) => {
        res.setHeader('content-type', 'application/json')
        try {
          const mod = await server.ssrLoadModule('/api/_lib/turn.ts')
          const result = await mod.getIceServers()
          res.statusCode = result.status
          res.end(JSON.stringify(result.body))
        } catch (e) {
          res.statusCode = 500
          res.end(JSON.stringify({ iceServers: [], error: (e as Error).message }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Expose non-VITE_ variables to the dev API middleware only (never to the client bundle).
  const env = loadEnv(mode, process.cwd(), '')
  for (const [k, v] of Object.entries(env)) if (!(k in process.env)) process.env[k] = v

  return {
    plugins: [react(), devApi()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
    },
    build: { chunkSizeWarningLimit: 2000 },
  }
})

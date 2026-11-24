import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { deepSeekEvents, parseDeepSeekRequest, requestDeepSeek } from './deepSeek'

const endpoint = '/api/agent/deepseek'
const maxBodyBytes = 32 * 1024

function reject(response: ServerResponse, status: number) {
  response.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
  response.end('DeepSeek trial unavailable')
}

function isLocalBrowserRequest(request: IncomingMessage) {
  const { host, origin } = request.headers
  return !!host && /^127\.0\.0\.1:\d+$/.test(host) && origin === `http://${host}` &&
    ['127.0.0.1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '') &&
    (!request.headers['sec-fetch-site'] || request.headers['sec-fetch-site'] === 'same-origin')
}

async function readRequest(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += data.length
    if (bytes > maxBodyBytes) return
    chunks.push(data)
  }
  const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
  return parseDeepSeekRequest(JSON.parse(body) as unknown)
}

/** Dev-only bridge. Never register a preview/static-host route or pass the key through Vite env. */
export function deepSeekDev(): Plugin {
  let active = false
  return {
    name: 'loopback-deepseek-trial',
    apply: (config, env) => env.command === 'serve' && env.mode === 'deepseek' && config.server?.host === '127.0.0.1',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== endpoint) { next(); return }
        if (!isLocalBrowserRequest(request)) { reject(response, 403); return }
        if (request.method !== 'POST') { reject(response, 405); return }
        if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') { reject(response, 415); return }
        const length = Number(request.headers['content-length'] ?? 0)
        if (length > maxBodyBytes) { reject(response, 413); return }
        const key = process.env.DEEPSEEK_API_KEY?.trim()
        if (!key) { reject(response, 503); return }
        if (active) { reject(response, 429); return }
        active = true
        const abort = new AbortController()
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(40_000)])
        const cancel = () => abort.abort()
        response.once('close', cancel)
        void (async () => {
          try {
            const payload = await readRequest(request).catch(() => undefined)
            if (response.destroyed) return
            if (!payload) { reject(response, 400); return }
            const upstream = await requestDeepSeek(payload, key, signal)
            if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.startsWith('text/event-stream')) {
              await upstream.body?.cancel().catch(() => undefined)
              reject(response, upstream.status === 429 ? 429 : 502)
              return
            }
            response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
              'X-Content-Type-Options': 'nosniff' })
            response.flushHeaders()
            for await (const event of deepSeekEvents(upstream.body, signal)) {
              if (response.destroyed) return
              response.write(`${JSON.stringify(event)}\n`)
            }
            response.end()
          } catch {
            // No request text, provider error body, or secret in logs or browser errors.
            if (!response.headersSent && !response.destroyed) reject(response, signal.aborted ? 504 : 502)
            else if (!response.destroyed) response.end()
          } finally {
            response.off('close', cancel)
            active = false
          }
        })()
      })
    },
  }
}

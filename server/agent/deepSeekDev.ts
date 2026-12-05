import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { agentApiPath, chatEndpoint, isLoopback, validApiKey, validApiModel } from '../../src/agent/apiConfig'
import { hasExactKeys, isDataRecord } from '../../src/core/scene'
import { deepSeekEvents, parseDeepSeekRequest, requestChatCompletion } from './deepSeek'

const maxBodyBytes = 32 * 1024
const loopbackAddresses = new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1'])

function reject(response: ServerResponse, status: number) {
  response.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
  response.end('Agent API request failed')
}

function isLocalBrowserRequest(request: IncomingMessage) {
  const { host, origin } = request.headers
  return !!host && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host) && origin === 'http://' + host &&
    loopbackAddresses.has(request.socket.remoteAddress ?? '') &&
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
  const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  if (!isDataRecord(input) || !hasExactKeys(input, ['baseUrl', 'model', 'context']) ||
    typeof input.baseUrl !== 'string' || typeof input.model !== 'string' || !validApiModel(input.model)) return
  const endpoint = chatEndpoint(input.baseUrl), context = parseDeepSeekRequest(input.context)
  if (endpoint && context) return { endpoint, context, model: input.model.trim() }
}

export function agentApiBridge(): Plugin {
  let active = false

  function middleware(envFallback: boolean) {
    return (request: IncomingMessage, response: ServerResponse, next: () => void) => {
      if (request.url !== agentApiPath) { next(); return }
      if (!isLocalBrowserRequest(request)) { reject(response, 403); return }
      if (request.method !== 'POST') { reject(response, 405); return }
      if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') { reject(response, 415); return }
      if (Number(request.headers['content-length']) > maxBodyBytes) { reject(response, 413); return }
      const authorization = request.headers.authorization
      const suppliedKey = authorization?.startsWith('Bearer ') ? authorization.slice(7) : ''
      if ((authorization && !suppliedKey) || !validApiKey(suppliedKey)) { reject(response, 400); return }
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
          const isOfficialDeepSeek = new URL(payload.endpoint).origin === 'https://api.deepseek.com'
          const key = suppliedKey || (envFallback && isOfficialDeepSeek ? process.env.DEEPSEEK_API_KEY?.trim() ?? '' : '')
          if (!validApiKey(key) || (!key && isOfficialDeepSeek)) { reject(response, 401); return }
          const upstream = await requestChatCompletion(payload.context, payload.endpoint, payload.model, key, signal)
          if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.startsWith('text/event-stream')) {
            await upstream.body?.cancel().catch(() => undefined)
            const status = upstream.status
            reject(response, status === 401 || status === 403 ? 401 : status === 400 ? 422 :
              [404, 422, 429].includes(status) ? status : 502)
            return
          }
          response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
            'X-Content-Type-Options': 'nosniff' })
          response.flushHeaders()
          for await (const event of deepSeekEvents(upstream.body, signal, payload.context.mode)) {
            if (response.destroyed) return
            response.write(JSON.stringify(event) + '\n')
          }
          response.end()
        } catch {
          if (!response.headersSent && !response.destroyed) reject(response, signal.aborted ? 504 : 502)
          else if (!response.destroyed) response.end()
        } finally {
          response.off('close', cancel)
          active = false
        }
      })()
    }
  }

  return {
    name: 'loopback-agent-api',
    configureServer(server) {
      if (isLoopback(server.config.server.host ?? 'localhost')) {
        server.middlewares.use(middleware(server.config.mode === 'deepseek'))
      }
    },
    configurePreviewServer(server) {
      if (isLoopback(server.config.preview.host ?? 'localhost')) server.middlewares.use(middleware(false))
    },
  }
}

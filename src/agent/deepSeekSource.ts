import { agentApiPath, type AgentApiConfig } from './apiConfig'
import type { AgentModelRequest } from './selectionContext'
import { streamLines } from './streamLines'

const errors: Record<number, string> = {
  400: 'api-config', 401: 'api-auth', 403: 'api-bridge', 404: 'api-endpoint',
  422: 'api-model', 429: 'api-limit', 504: 'api-timeout',
}

export class AgentApiError extends Error {
  constructor(readonly code: string) { super(code) }
}

export function createApiSource({ baseUrl, model, apiKey }: AgentApiConfig) {
  return async function* stream(request: AgentModelRequest, signal: AbortSignal): AsyncGenerator<unknown> {
    const response = await fetch(agentApiPath, { method: 'POST', redirect: 'error', signal, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
      body: JSON.stringify({ baseUrl, model, context: request }) })
    if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
      await response.body?.cancel().catch(() => undefined)
      throw new AgentApiError(response.ok ? 'api-bridge' : errors[response.status] ?? 'stream-error')
    }
    for await (const line of streamLines(response.body, 128 * 1024, signal)) {
      if (line) yield JSON.parse(line) as unknown
    }
  }
}

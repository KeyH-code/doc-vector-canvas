import type { AgentModelRequest } from './selectionContext'
import { streamLines } from './streamLines'

export const deepSeekTrialEnabled = import.meta.env.DEV && import.meta.env.MODE === 'deepseek'

export async function* streamDeepSeek(request: AgentModelRequest, signal: AbortSignal): AsyncGenerator<unknown> {
  if (!deepSeekTrialEnabled) throw new Error('online-disabled')
  const response = await fetch('/api/agent/deepseek', { method: 'POST', redirect: 'error', signal, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('online-unavailable')
  }
  for await (const line of streamLines(response.body, 128 * 1024, signal)) {
    if (line) yield JSON.parse(line) as unknown
  }
}

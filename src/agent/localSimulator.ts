import type { AgentStreamEvent } from './replyStream'
import { demoStyleTargets, type AgentModelRequest } from './selectionContext'

function pause(signal?: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal?.aborted) { resolve(); return }
    const stop = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      resolve()
    }
    const timer = setTimeout(stop, 100)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

/** An offline, deterministic adapter. It receives only the model-facing payload. */
export async function* streamLocalAgent(request: AgentModelRequest, signal?: AbortSignal): AsyncGenerator<AgentStreamEvent> {
  const targets = demoStyleTargets(request)
  const updates = request.objects.flatMap(({ ref, style }) => targets.includes(ref) &&
    (style.stroke.toLowerCase() !== '#0000ff' || style.strokeStyle !== 'dashed') ? [{ ref, changes: { stroke: '#0000ff', strokeStyle: 'dashed' } }] : [])
  const chunks = updates.length ? ['我会先预览蓝色虚线，', '只处理明确要求改动的图元。', '你确认保留后才会应用。'] : targets.length ?
    ['目标已经是蓝色虚线。', '没有需要应用的变化。'] :
    ['这是本地模拟回复，不会改动你的画布。', '如需试改图，请在选中的图元上右键输入「改成蓝色虚线」，不另加补充指令。']
  for (const [index, text] of chunks.entries()) {
    if (index) await pause(signal)
    if (signal?.aborted) return
    yield { kind: 'text-delta', text }
  }
  if (!signal?.aborted) yield updates.length ? { kind: 'complete', proposal: { kind: 'style', updates } } : { kind: 'complete' }
}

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
  if (request.sourceText) {
    const excerpt = request.sourceText.slice(0, 1020)
    yield { kind: 'text-delta', text: '所选原文摘录：\n' + excerpt + (excerpt.length < request.sourceText.length ? '…' : '') }
    if (!signal?.aborted) yield { kind: 'complete' }
    return
  }
  if (request.historySelection) {
    const styles = request.objects.map(({ style }, index) =>
      String(index + 1) + '：' + style.stroke + '，线宽 ' + style.strokeWidth + '，' + (style.strokeStyle === 'dashed' ? '虚线' : '实线') +
      (style.fill ? '，填充 ' + style.fill : ''))
    const widths = request.objects.map(object => object.style.strokeWidth)
    const widest = widths.flatMap((width, index) => width === Math.max(...widths) ? [index + 1] : [])
    if (signal?.aborted) return
    const answer = /粗|线宽/.test(request.instruction) && widths.length > 1 ? '线宽最大的是第 ' + widest.join('、') + ' 项。' : ''
    if (answer) yield { kind: 'text-delta', text: answer }
    if (signal?.aborted) return
    yield { kind: 'text-delta', text: styles.join('；') + '。' }
    yield { kind: 'complete' }
    return
  }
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

import { describeAgentConnections } from './connectionContext'
import { styleFromInstruction } from './styleInstruction'
import { flowFromText } from './flowDiagram'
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
  if (signal?.aborted) return
  const question = request.instruction || request.interactions.map(mark => mark.text).join(' ')
  const asksAboutConnections = /连接|吸附|端点|起点|终点|指向|流向|接到|连到|连着|相连|关系|流程|怎么读/.test(question) &&
    !/改成|改为|改下|设置|设为|调成|调为|加粗|变细/.test(question)
  if (request.objects.length && !demoStyleTargets(request).length && asksAboutConnections) {
    yield { kind: 'text-delta', text: request.connections ? describeAgentConnections(request.connections) : '当前选区没有记录到显式端点绑定。' }
    if (!signal?.aborted) yield { kind: 'complete' }
    return
  }
  if (request.mode === 'style') {
    const result = styleFromInstruction(request)
    const updates = result?.updates
    if (result) {
      yield { kind: 'text-delta', text: updates?.length ? '已准备选中图元的样式建议，请核对预览。' : '选中图元已经是所要求的样式。' }
      if (!signal?.aborted) yield updates?.length ? { kind: 'complete', proposal: { kind: 'style', updates } } : { kind: 'complete' }
      return
    }
  }
  if (request.mode === 'diagram' && request.sourceText) {
    const proposal = flowFromText(request.instruction) ?? flowFromText(request.sourceText)
    yield { kind: 'text-delta', text: proposal ? '已从步骤整理出流程图。请检查步骤和连接。' :
      '本地可从编号、项目符号或箭头分隔的 2–8 个步骤生成流程图。可在指令中补充步骤，或用在线模式整理原文。' }
    if (!signal?.aborted) yield proposal ? { kind: 'complete', proposal } : { kind: 'complete' }
    return
  }
  if (request.sourceText) {
    const excerpt = request.sourceText.slice(0, 1020)
    yield { kind: 'text-delta', text: '所选原文摘录：\n' + excerpt + (excerpt.length < request.sourceText.length ? '…' : '') }
    if (!signal?.aborted) yield { kind: 'complete' }
    return
  }
  if (request.historySelection || (request.objects.length && !demoStyleTargets(request).length)) {
    const styles = request.objects.map(({ style }, index) =>
      String(index + 1) + '：' + style.stroke + '，线宽 ' + style.strokeWidth + '，' + (style.strokeStyle === 'dashed' ? '虚线' : '实线') +
      (style.fill ? '，填充 ' + style.fill : ''))
    const widths = request.objects.map(object => object.style.strokeWidth)
    const widest = widths.flatMap((width, index) => width === Math.max(...widths) ? [index + 1] : [])
    if (signal?.aborted) return
    const answer = /粗|线宽/.test(request.instruction || request.interactions.map(mark => mark.text).join(' ')) && widths.length > 1 ? '线宽最大的是第 ' + widest.join('、') + ' 项。' : ''
    if (answer) yield { kind: 'text-delta', text: answer }
    if (signal?.aborted) return
    yield { kind: 'text-delta', text: '当前图元样式：' }
    if (signal?.aborted) return
    yield { kind: 'text-delta', text: styles.join('；') + '。' }
    if (!signal?.aborted) yield { kind: 'complete' }
    return
  }
  const targets = demoStyleTargets(request)
  const updates = request.objects.flatMap(({ ref, style }) => targets.includes(ref) &&
    (style.stroke.toLowerCase() !== '#0000ff' || style.strokeStyle !== 'dashed') ? [{ ref, changes: { stroke: '#0000ff', strokeStyle: 'dashed' } }] : [])
  const chunks = updates.length ? ['我会先预览蓝色虚线，', '只处理明确要求改动的图元。', '你确认保留后才会应用。'] : targets.length ?
    ['目标已经是蓝色虚线。', '没有需要应用的变化。'] :
    ['请选择原文或图元作为本轮输入。', '有了引用后，可以读取文字、生成流程图或核对图元样式。']
  for (const [index, text] of chunks.entries()) {
    if (index) await pause(signal)
    if (signal?.aborted) return
    yield { kind: 'text-delta', text }
  }
  if (!signal?.aborted) yield updates.length ? { kind: 'complete', proposal: { kind: 'style', updates } } : { kind: 'complete' }
}

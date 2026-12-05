import { describe, expect, it } from 'vitest'
import { deepSeekEvents, parseDeepSeekRequest } from '../../server/agent/deepSeek'
import { consumeAgentStream } from '../../src/agent/replyStream'
import { buildAgentContext } from '../../src/agent/selectionContext'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'

const address = { projectId: 'e8-demo', pageId: 'p2' }
const built = buildAgentContext(graphFixture(), address, [
  { address, objectIds: ['incoming', 'main'], text: '改成蓝色虚线' },
  { address, objectIds: ['crossing'], text: '第三条表示什么？' },
], '')
if (!built.ok) throw new Error(built.code)
const { context } = built
const event = (content: string | null, finish_reason: string | null = null) => `data: ${JSON.stringify({
  choices: [{ index: 0, delta: { content }, finish_reason }],
})}\r\n\r\n`
const marker = '\n@@CANVAS_PROPOSAL@@\n'
const change = (ref: string) => ({ ref, changes: { stroke: '#0000ff', strokeStyle: 'dashed' } })
const proposal = JSON.stringify({ kind: 'style', updates: [change('o1'), change('o2')] })

function source(input: string) {
  const data = new TextEncoder().encode(input)
  return new ReadableStream<Uint8Array>({ start(controller) {
    for (let i = 0; i < data.length; i += 7) controller.enqueue(data.slice(i, i + 7))
    controller.close()
  } })
}

describe('DeepSeek 在线试验 · 数据边界与流适配', () => {
  it('服务器只接受有界的本轮文字、标记别名、类型和样式', () => {
    const payload = context.request
    expect(parseDeepSeekRequest(payload)).toEqual(payload)
    expect(parseDeepSeekRequest({ ...payload, pageId: 'p2' })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...payload, objects: [{ ...payload.objects[0], x: 20 }] })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...payload, instruction: 'a'.repeat(1001) })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...payload, interactions: [{ text: '问题', refs: ['other-id'] }] })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...payload, interactions: [payload.interactions[0]] })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...payload, interactions: [{ ...payload.interactions[0], id: 'real-id' }] })).toBeUndefined()
  })

  it('只接收绑定到本轮选区的连接，并拒绝泄露内部 ID 或修改邻接图元', async () => {
    const connections = context.request.connections!
    const link = connections.links[0], binding = link.start.binding!
    const invalidBinding = { ...link.start, binding: { ...binding, targetId: 'raw-id' } }
    expect(parseDeepSeekRequest({ ...context.request, connections: { ...connections,
      links: [{ ...link, start: invalidBinding }, ...connections.links.slice(1)],
    } })).toBeUndefined()
    const relatedEdit = JSON.stringify({ kind: 'style', updates: [change('r1')] })
    const raw = event('建议' + marker + relatedEdit) + event(null, 'stop') + 'data: [DONE]\n\n'
    await expect(consumeAgentStream(context, deepSeekEvents(source(raw)), () => undefined))
      .resolves.toEqual({ ok: false, code: 'out-of-scope' })
  })

  it('接收已选择的原文或图元范围，拒绝混用与内部字段', () => {
    const input = { instruction: '请解释', interactions: [], objects: [], sourceText: '选中的原文' }
    expect(parseDeepSeekRequest(input)).toEqual(input)
    expect(parseDeepSeekRequest({ ...input, mode: 'diagram' })).toEqual({ ...input, mode: 'diagram' })
    expect(parseDeepSeekRequest({ ...input, bounds: { width: 100 } })).toBeUndefined()
    expect(parseDeepSeekRequest({ ...input, mode: 'style' })).toBeUndefined()
    const styles = { instruction: '改红色', interactions: [], objects: [context.request.objects[0]], mode: 'style' }
    expect(parseDeepSeekRequest(styles)).toEqual(styles)
    expect(parseDeepSeekRequest({ ...styles, historySelection: ['o1'] })).toBeUndefined()
  })

  it('切分的 UTF-8、SSE 和分隔标记得到可流式展示的文字与完整建议', async () => {
    const raw = ': keep-alive\r\n\r\n' + event('第一段') + event('第二段' + marker.slice(0, 5)) + event(marker.slice(5) + proposal) +
      event(null, 'stop') + 'data: [DONE]\n\n'
    const deltas: string[] = []
    const result = await consumeAgentStream(context, deepSeekEvents(source(raw)), text => deltas.push(text))
    expect(deltas).toEqual(['第一段', '第二段'])
    expect(result).toMatchObject({ ok: true, text: '第一段第二段', edit: { commands: [{ id: 'incoming' }, { id: 'main' }] } })
  })

  it('画图模式恢复没有分隔标记的流程结构，说明正文保持可读', async () => {
    const plan = { kind: 'flow', nodes: ['输入', '输出', '旁注'], edges: [[0, 1]] }
    const raw = event('根据原文整理。\n\n提案结构：\n') + event(JSON.stringify(plan)) +
      event('\n\n说明：旁注保持独立。') + event(null, 'stop') + 'data: [DONE]\n\n'
    const events: unknown[] = []
    for await (const entry of deepSeekEvents(source(raw), undefined, 'diagram')) events.push(entry)
    expect(events).toEqual([{ kind: 'text-delta', text: '根据原文整理。\n\n说明：旁注保持独立。' },
      { kind: 'complete', proposal: plan }])
    let ordinary: unknown
    for await (const entry of deepSeekEvents(source(raw))) ordinary = entry
    expect(ordinary).toEqual({ kind: 'complete' })
  })

  it('在线建议仍不能改只读标记，前面的合法修改也丢弃', async () => {
    const raw = event('预览' + marker + JSON.stringify({ kind: 'style', updates: [change('o1'), change('o3')] })) +
      event(null, 'stop') + 'data: [DONE]\n\n'
    await expect(consumeAgentStream(context, deepSeekEvents(source(raw)), () => undefined)).resolves.toEqual({ ok: false, code: 'out-of-scope' })
  })

  it.each([
    event('说明' + marker + proposal) + event(null, 'length') + 'data: [DONE]\n\n',
    event('说明' + marker + proposal) + event(null, 'stop'),
    event('说明' + marker + proposal) + 'data: [DONE]\n\n',
    event('说明' + marker + '{') + event(null, 'stop') + 'data: [DONE]\n\n',
    event('说明' + marker + proposal) + event(null, 'stop') + 'data: [DONE]\n\n' + event('意外尾部'),
  ])('截断、非正常结束或无效 JSON 不返回可写建议 %#', async raw => {
    await expect(consumeAgentStream(context, deepSeekEvents(source(raw)), () => undefined)).resolves.toMatchObject({ ok: false })
  })
})

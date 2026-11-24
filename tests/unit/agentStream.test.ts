import { describe, expect, it } from 'vitest'
import { buildAgentContext } from '../../src/agent/selectionContext'
import { consumeAgentStream } from '../../src/agent/replyStream'
import { streamLocalAgent } from '../../src/agent/localSimulator'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'

const address = { projectId: 'e8-demo', pageId: 'p2' }
const proposal = { kind: 'style', updates: [{ ref: 'o1', changes: { stroke: '#0000ff' } }] }

function context(instruction = '') {
  const built = buildAgentContext(graphFixture(), address, [
    { address, objectIds: ['incoming', 'main'], text: '改成蓝色虚线' },
    { address, objectIds: ['crossing'], text: '第三条表示什么？' },
  ], instruction)
  if (!built.ok) throw new Error(built.code)
  return built.context
}

async function* events(...input: unknown[]) { yield* input }

function pendingStep() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

describe('A1 · 流式输出', () => {
  it('逐段通知文字，但流正常结束前不返回可用改图建议', async () => {
    const tail = pendingStep(), first = pendingStep()
    async function* source() {
      yield { kind: 'text-delta', text: '只改前两条。' }
      yield { kind: 'complete', proposal }
      await tail.promise
    }
    const chunks: string[] = []
    let finished = false
    const pending = consumeAgentStream(context(), source(), text => { chunks.push(text); first.resolve() })
      .then(result => { finished = true; return result })
    await first.promise
    expect(chunks).toEqual(['只改前两条。'])
    expect(finished).toBe(false)
    tail.resolve()
    expect(await pending).toEqual({ ok: true, text: '只改前两条。', edit: { ...address, commands: [
      { type: 'update', id: 'incoming', changes: { stroke: '#0000ff' } },
    ] } })
  })

  it.each([
    [{ kind: 'text-delta', text: '半截' }],
    [{ kind: 'text-delta', text: '长'.repeat(1201) }, { kind: 'complete' }],
    [{ kind: 'text-delta', text: '给用户的文字', proposal }, { kind: 'complete' }],
    [{ kind: 'complete', proposal }, { kind: 'text-delta', text: '不允许的尾部' }],
    [{ kind: 'complete', proposal }, { kind: 'complete' }],
    [{ kind: 'complete' }],
  ] as unknown[][])('非正常完整流不产生建议 %#', (...input) => {
    return expect(consumeAgentStream(context(), events(...input), () => undefined)).resolves.toEqual({ ok: false, code: 'invalid-response' })
  })

  it('中断或越权不会生成可提交建议', async () => {
    async function* broken() {
      yield { kind: 'text-delta', text: '半截' }
      throw new Error('provider error')
    }
    expect(await consumeAgentStream(context(), broken(), () => undefined)).toEqual({ ok: false, code: 'stream-error' })
    const forbidden = { kind: 'style', updates: [...proposal.updates, { ref: 'o3', changes: { stroke: '#0000ff' } }] }
    expect(await consumeAgentStream(context(), events({ kind: 'complete', proposal: forbidden }), () => undefined))
      .toEqual({ ok: false, code: 'out-of-scope' })
  })

  it('离线模拟器分段输出，只有明确改图标记生成样式建议', async () => {
    const local = context(), chunks: string[] = []
    const result = await consumeAgentStream(local, streamLocalAgent(local.request), text => chunks.push(text))
    expect(chunks.length).toBeGreaterThan(1)
    expect(result).toEqual({ ok: true, text: chunks.join(''), edit: { ...address, commands: [
      { type: 'update', id: 'incoming', changes: { stroke: '#0000ff', strokeStyle: 'dashed' } },
      { type: 'update', id: 'main', changes: { stroke: '#0000ff', strokeStyle: 'dashed' } },
    ] } })
  })

  it('只有文字的回复逐段到达，不生成改图建议', async () => {
    const local = context('先不要修改'), chunks: string[] = []
    const result = await consumeAgentStream(local, streamLocalAgent(local.request), text => chunks.push(text))
    expect(chunks.length).toBeGreaterThan(1)
    expect(result).toEqual({ ok: true, text: chunks.join('') })
  })

  it('取消之后不显示后续片段，也不返回建议', async () => {
    const local = context(), chunks: string[] = [], controller = new AbortController()
    const result = await consumeAgentStream(local, streamLocalAgent(local.request, controller.signal), text => {
      chunks.push(text)
      controller.abort()
    }, controller.signal)
    expect(chunks).toHaveLength(1)
    expect(result).toEqual({ ok: false, code: 'cancelled' })
  })
})

import { describe, expect, it } from 'vitest'
import { createAgentInteraction, type AgentEditorContext, type AgentInteractionState } from '../../src/agent/interaction'
import type { AgentModelRequest } from '../../src/agent/selectionContext'
import { createHistory, redo, submitPage, undo } from '../../src/core/history'
import { encodeProject } from '../../src/project/projectFile'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'

const address = { projectId: 'e8-demo', pageId: 'p2' }
const complete = { kind: 'complete', proposal: { kind: 'style', updates: ['o1', 'o2'].map(ref => ({ ref,
  changes: { stroke: '#0000ff', strokeStyle: 'dashed' } })) } }

function pending() {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}

async function* valid(_request: AgentModelRequest, _signal: AbortSignal) {
  yield { kind: 'text-delta', text: '先看建议。' }
  yield complete
}

function setup(stream: (request: AgentModelRequest, signal: AbortSignal) => AsyncIterable<unknown> = valid) {
  const history = createHistory(graphFixture())
  let editor: AgentEditorContext = { history, address, projectGeneration: 0, selection: ['incoming', 'main'], blocked: false }
  let snapshot: AgentInteractionState = { drafts: [], turns: [] }
  const agent = createAgentInteraction(editor, next => { snapshot = next }, stream)
  const sync = (patch: Partial<AgentEditorContext>) => { editor = { ...editor, ...patch }; agent.sync(editor) }
  const mark = (text = '改成蓝色虚线') => {
    expect(agent.beginDraft()).toEqual({ ok: true })
    expect(agent.confirmDraft(text)).toEqual({ ok: true })
  }
  const send = (text = '') => {
    const result = agent.send(text)
    if (!result.ok) throw new Error(result.code)
    return result.done
  }
  return { agent, sync, mark, send, history, snapshot: () => snapshot }
}

describe('A1.2 · Agent 会话', () => {
  it('在线确认前不启动模型；确认时发送与审阅 JSON 一致的本轮数据', async () => {
    const run = setup()
    const sent: AgentModelRequest[] = []
    run.mark()
    const review = run.agent.prepareOnline('')
    if (!review.ok) throw new Error(review.code)
    expect(run.snapshot().turns).toHaveLength(0)
    const plan = run.agent.sendOnline(review.review, (request, signal) => { sent.push(request); return valid(request, signal) })
    if (!plan.ok) throw new Error(plan.code)
    await plan.done
    expect(sent).toEqual([JSON.parse(review.review.payload)])
    expect(run.snapshot().turns[0].mode).toBe('deepseek')
    expect(run.snapshot().preview?.view.writtenIds).toEqual(['incoming', 'main'])
    expect(run.agent.sendOnline(review.review, valid)).toEqual({ ok: false, code: 'stale-context' })
  })

  it('审核后切页再切回或移除标记，都必须重新审核才能发送', () => {
    const run = setup()
    run.mark()
    const review = run.agent.prepareOnline('')
    if (!review.ok) throw new Error(review.code)
    run.sync({ address: { ...address, pageId: 'p1' } })
    run.sync({ address })
    expect(run.agent.sendOnline(review.review, valid)).toEqual({ ok: false, code: 'stale-context' })
    run.mark()
    const next = run.agent.prepareOnline('')
    if (!next.ok) throw new Error(next.code)
    run.agent.removeDraft(run.snapshot().drafts[0].number)
    expect(run.agent.sendOnline(next.review, valid)).toEqual({ ok: false, code: 'stale-context' })
    expect(run.snapshot().turns).toHaveLength(0)
  })

  it('同页改选保留已确认的标记；发送只用冻结的选择而非最后一次选区', async () => {
    const seen: AgentModelRequest[] = []
    const run = setup((request, signal) => { seen.push(request); return valid(request, signal) })
    run.mark()
    run.sync({ selection: ['crossing'] })
    run.mark('第三条表示什么？')
    expect(run.snapshot().drafts.map(({ objectIds }) => objectIds)).toEqual([['incoming', 'main'], ['crossing']])
    expect(seen).toHaveLength(0)
    await run.send()
    expect(seen[0].interactions).toEqual([{ text: '改成蓝色虚线', refs: ['o1', 'o2'] }, { text: '第三条表示什么？', refs: ['o3'] }])
    expect(run.snapshot().drafts).toEqual([])
    expect(run.snapshot().preview?.view.writtenIds).toEqual(['incoming', 'main'])
  })

  it('切页清除未发草稿；改选会关闭未确认的小框但不动已确认标记', () => {
    const run = setup()
    run.mark()
    run.agent.beginDraft()
    run.sync({ selection: ['crossing'] })
    expect(run.agent.confirmDraft('改成蓝色虚线')).toEqual({ ok: false, code: 'stale-context' })
    expect(run.snapshot().drafts).toHaveLength(1)
    run.sync({ address: { ...address, pageId: 'p1' } })
    run.sync({ address })
    expect(run.snapshot().drafts).toEqual([])
    expect(run.agent.send('')).toEqual({ ok: false, code: 'invalid-instruction' })
  })

  it('预览和取消不写历史，保留只能对当前建议执行一次', async () => {
    const run = setup()
    const original = encodeProject(run.history.scene)
    run.mark()
    await run.send()
    const first = run.snapshot().preview!.turnId
    run.agent.discard(first)
    expect(run.snapshot().preview).toBeUndefined()
    expect(run.agent.keep(first)).toEqual({ ok: false, code: 'stale-context' })
    expect(encodeProject(run.history.scene)).toBe(original)
    run.mark()
    await run.send()
    const second = run.snapshot().preview!.turnId
    expect(run.agent.keep(first)).toEqual({ ok: false, code: 'stale-context' })
    const kept = run.agent.keep(second)
    if (!kept.ok) throw new Error(kept.code)
    expect(kept.history.past).toHaveLength(1)
    expect(undo(kept.history).scene).toBe(run.history.scene)
    expect(run.agent.keep(second)).toEqual({ ok: false, code: 'stale-context' })
  })

  it.each(['switch-page', 'selection', 'manual-start', 'manual-history', 'undo', 'close', 'reopen'] as const)(
    '失效后不复活已生成的建议：%s', async reason => {
      const run = setup()
      const manual = submitPage(run.history, 'p2', [{ type: 'update', id: 'process', changes: { x: 130 } }]).history
      if (reason === 'undo') run.sync({ history: manual })
      run.mark()
      await run.send()
      const turn = run.snapshot().preview!.turnId
      if (reason === 'switch-page') { run.sync({ address: { ...address, pageId: 'p1' } }); run.sync({ address }) }
      if (reason === 'selection') { run.sync({ selection: [] }); run.sync({ selection: ['incoming', 'main'] }) }
      if (reason === 'manual-start') { run.sync({ blocked: true }); run.sync({ blocked: false }) }
      if (reason === 'manual-history') run.sync({ history: manual })
      if (reason === 'undo') {
        const moved = undo(manual)
        run.sync({ history: moved })
        expect(redo(moved).scene).toBe(manual.scene)
      }
      if (reason === 'close') run.agent.close()
      if (reason === 'reopen') run.sync({ history: createHistory(run.history.scene), projectGeneration: 1 })
      expect(run.snapshot().preview).toBeUndefined()
      expect(run.agent.keep(turn)).toEqual({ ok: false, code: 'stale-context' })
      if (reason === 'reopen') expect(run.snapshot().turns).toEqual([])
      else expect(run.snapshot().turns[0].status).toBe('cancelled')
    })

  it('相同选区不同顺序不会把建议标成陈旧', async () => {
    const run = setup()
    run.mark()
    await run.send()
    run.sync({ selection: ['main', 'incoming'] })
    expect(run.snapshot().preview).toBeDefined()
  })

  it('新请求取代旧请求：已显示的部分可回看，后到的文字和建议不能复活', async () => {
    const first = pending(), late = pending(), observed: AbortSignal[] = []
    const run = setup(async function* (request, signal) {
      observed.push(signal)
      if (request.instruction) { yield { kind: 'text-delta', text: '新回复' }; yield { kind: 'complete' }; return }
      yield { kind: 'text-delta', text: '旧回复首段' }
      first.release()
      await late.wait
      yield { kind: 'text-delta', text: '迟到的片段' }
      yield complete
    })
    run.mark()
    const old = run.send()
    await first.wait
    expect(run.snapshot().turns[0].text).toBe('旧回复首段')
    expect(run.snapshot().preview).toBeUndefined()
    await run.send('新问题')
    expect(observed[0].aborted).toBe(true)
    late.release()
    await old
    expect(run.snapshot().turns.map(({ text, status }) => ({ text, status }))).toEqual([
      { text: '旧回复首段', status: 'cancelled' }, { text: '新回复', status: 'complete' },
    ])
    expect(run.snapshot().preview).toBeUndefined()
  })

  it('关闭窗口会清理在途和草稿，且阻断迟到的完整建议', async () => {
    const first = pending(), late = pending()
    const run = setup(async function* () {
      yield { kind: 'text-delta', text: '部分文字' }
      first.release()
      await late.wait
      yield complete
    })
    run.mark()
    const work = run.send()
    await first.wait
    run.mark('尚未发送')
    run.agent.close()
    late.release()
    await work
    expect(run.snapshot()).toMatchObject({ drafts: [], turns: [{ text: '部分文字', status: 'cancelled' }] })
    expect(run.snapshot().preview).toBeUndefined()
  })

  it('手工编辑未完成时不创建草稿、不启动请求，也不发布历史', () => {
    const run = setup()
    run.sync({ blocked: true })
    expect(run.agent.beginDraft()).toEqual({ ok: false, code: 'editor-busy' })
    expect(run.agent.send('问题')).toEqual({ ok: false, code: 'editor-busy' })
    expect(run.history.past).toHaveLength(0)
  })
})

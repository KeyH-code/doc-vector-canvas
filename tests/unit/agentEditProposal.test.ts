import { describe, expect, it } from 'vitest'
import { createAgentEditScope } from '../../src/agent/editProposal'
import { validateAgentProposal, type AgentEditRequest } from '../../src/agent/proposal'
import { buildAgentContext } from '../../src/agent/selectionContext'
import { createHistory, redo, submitPage, undo } from '../../src/core/history'
import { readSceneGraph } from '../../src/core/sceneGraph'
import { encodeProject } from '../../src/project/projectFile'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'

const address = { projectId: 'e8-demo', pageId: 'p2' }
const reply = { kind: 'style', updates: ['o1', 'o2'].map(ref => ({ ref, changes: { stroke: '#0000ff', strokeStyle: 'dashed' } })) }

function setup(withRedo = false) {
  const first = createHistory(graphFixture())
  const handEdit = submitPage(first, 'p1', [{ type: 'update', id: 'process', changes: { x: 30 } }])
  const history = withRedo ? undo(handEdit.history) : first
  const built = buildAgentContext(history.scene, address, [
    { address, objectIds: ['incoming', 'main'], text: '改成蓝色虚线' },
    { address, objectIds: ['crossing'], text: '第三条表示什么？' },
  ], '')
  if (!built.ok) throw new Error(built.code)
  const scope = createAgentEditScope(history, built.context)
  const validated = validateAgentProposal(built.context, reply)
  if (!scope || !validated.ok) throw new Error('fixture: expected a scoped, valid edit')
  return { history, scope, request: validated.request }
}

describe('A1.2 · E8 原位推演和受限保留', () => {
  it('推演仅返回页视图，放弃后场景、存档及撤销/重做不动', () => {
    const { history, scope, request } = setup(true)
    const baseline = encodeProject(history.scene), future = history.future[0]
    const result = scope.preview(request)
    if (!result.ok) throw new Error(result.code)
    expect(result.view.writtenIds).toEqual(['incoming', 'main'])
    expect(result.view.before).toBe(history.scene.document!.pages[1].scene)
    expect(result.view.after.objects.find(item => item.id === 'incoming')).toMatchObject({ strokeStyle: 'dashed' })
    expect(encodeProject(history.scene)).toBe(baseline)
    expect(history.past).toHaveLength(0)
    expect(redo(history).scene).toBe(future)
  })

  it('确认复用推演的批次；一次撤销恢复且不改另页、底稿或绑定', () => {
    const { history, scope, request } = setup()
    const candidate = scope.preview(request)
    if (!candidate.ok) throw new Error(candidate.code)
    // Future consumers may adapt display data. It must not change the approved command batch.
    const command = request.commands[0]
    if (command.type !== 'update') throw new Error('expected update')
    Reflect.set(command.changes, 'stroke', '#ff0000')
    const result = candidate.keep(history)
    if (!result.ok) throw new Error(result.code)
    expect(result.history.past).toEqual([history.scene])
    expect(result.history.scene.document!.source).toBe(history.scene.document!.source)
    expect(result.history.scene.document!.pages[0]).toBe(history.scene.document!.pages[0])
    expect(result.history.scene.document!.pages[1].scene).toEqual(candidate.view.after)
    expect(readSceneGraph(result.history.scene, address)?.relations).toEqual(readSceneGraph(history.scene, address)?.relations)
    expect(undo(result.history).scene).toBe(history.scene)
    expect(redo(undo(result.history)).scene).toBe(result.history.scene)
  })

  it('E8 拒绝借只读标记、跨页地址或陈旧快照提交；原重做分支保留', () => {
    const { history, scope, request } = setup(true)
    const bad: AgentEditRequest = { ...request, commands: [...request.commands,
      { type: 'update', id: 'crossing', changes: { stroke: '#0000ff' } }] }
    expect(scope.preview(bad)).toMatchObject({ ok: false, code: 'out-of-scope', index: 2 })
    expect(scope.preview({ ...request, pageId: 'p1' })).toMatchObject({ ok: false, code: 'out-of-scope' })
    const candidate = scope.preview(request)
    if (!candidate.ok) throw new Error(candidate.code)
    const reopened = createHistory(history.scene)
    expect(candidate.keep(reopened)).toMatchObject({ ok: false, code: 'stale-scope', history: reopened })
    expect(redo(history).scene).toBe(history.future[0])
  })
})

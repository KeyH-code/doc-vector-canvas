import { describe, expect, it } from 'vitest'
import { buildAgentContext } from '../../src/agent/selectionContext'
import { validateAgentProposal } from '../../src/agent/proposal'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'

const address = { projectId: 'e8-demo', pageId: 'p2' }
const edit = { ref: 'o1', changes: { stroke: '#0000ff', strokeStyle: 'dashed' } }
const reply = (...updates: unknown[]) => ({ kind: 'style', updates })

function context() {
  const result = buildAgentContext(graphFixture(), address, [
    { address, objectIds: ['incoming', 'main', 'process'], text: '改成蓝色虚线' },
    { address, objectIds: ['crossing'], text: '第三条表示什么？' },
  ], '')
  if (!result.ok) throw new Error(result.code)
  return result.context
}

describe('A1 · 校验完整改图建议', () => {
  it('只把经校验的样式映射成当前项目页内的 update', () => {
    expect(validateAgentProposal(context(), reply(edit, { ref: 'o2', changes: { strokeWidth: 9 } },
      { ref: 'o3', changes: { fill: 'transparent' } }))).toEqual({ ok: true, request: { ...address, commands: [
      { type: 'update', id: 'incoming', changes: edit.changes },
      { type: 'update', id: 'main', changes: { strokeWidth: 9 } },
      { type: 'update', id: 'process', changes: { fill: 'transparent' } },
    ] } })
  })

  it('答疑对象虽在上下文中，混入合法改动仍会整批拒绝', () => {
    expect(validateAgentProposal(context(), reply(edit, { ...edit, ref: 'o4' }))).toEqual({ ok: false, code: 'out-of-scope' })
  })

  it.each([
    [{ kind: 'create', updates: [edit] }, 'invalid-response'],
    [{ ...reply(edit), ...address }, 'invalid-response'],
    [{ ...reply(edit), grant: {} }, 'invalid-response'],
    [reply(), 'no-changes'],
    [reply(edit, { ...edit, ref: 'unknown' }), 'out-of-scope'],
    [reply(edit, { ...edit, ref: 'incoming' }), 'out-of-scope'],
    [reply(edit, edit), 'invalid-response'],
    [reply(edit, { ...edit, ref: 'o2', type: 'delete' }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { x: 50 } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { endBinding: null } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { fill: 'transparent' } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { stroke: '#abc' } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { strokeStyle: 'dotted' } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { strokeWidth: '1' } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { strokeWidth: Infinity } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { strokeWidth: -1 } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: { strokeWidth: 97 } }), 'invalid-response'],
    [reply(edit, { ref: 'o2', changes: {} }), 'invalid-response'],
  ] as const)('拒绝无效建议 %#', (response, code) => {
    expect(validateAgentProposal(context(), response)).toEqual({ ok: false, code })
  })

  it('色值大小写、默认实线或等值线宽不会成为写入', () => {
    expect(validateAgentProposal(context(), reply({ ref: 'o1', changes: { stroke: '#243F70', strokeStyle: 'solid', strokeWidth: 3 } })))
      .toEqual({ ok: false, code: 'no-changes' })
    expect(validateAgentProposal(context(), reply({ ref: 'o1', changes: { strokeStyle: 'solid', strokeWidth: 0 } })))
      .toEqual({ ok: true, request: { ...address, commands: [{ type: 'update', id: 'incoming', changes: { strokeWidth: 0 } }] } })
  })
})

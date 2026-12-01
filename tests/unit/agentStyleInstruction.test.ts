import { describe, expect, it } from 'vitest'
import { buildAgentContext } from '../../src/agent/selectionContext'
import { styleFromInstruction } from '../../src/agent/styleInstruction'
import { validateAgentProposal } from '../../src/agent/proposal'

const address = { projectId: 's', pageId: null }
const project = { id: 's', objects: [
  { id: 'shape', type: 'rectangle' as const, x: 10, y: 10, width: 50, height: 60, rotation: 0,
    stroke: '#243f70', strokeWidth: 2, fill: '#f1f6ff' },
  { id: 'other', type: 'arrow' as const, x: 5, y: 10, dx: 15, dy: 10, rotation: 0, stroke: '#243f70', strokeWidth: 1 },
] }

function style(instruction: string, styleIds = ['shape']) {
  const result = buildAgentContext(project, address, [], instruction, { styleIds })
  if (!result.ok) throw new Error(result.code)
  return result.context
}

describe('bounded styles', () => {
  it('converts a compound request into scoped style changes', () => {
    const context = style('描边改成橙色虚线，线宽 4.5，填充浅蓝色')
    const changes = { stroke: '#ea580c', strokeStyle: 'dashed', strokeWidth: 4.5, fill: '#93c5fd' }
    const parsed = styleFromInstruction(context.request)
    expect(parsed).toEqual({ updates: [{ ref: 'o1', changes }] })
    expect(validateAgentProposal(context, { kind: 'style', ...parsed })).toMatchObject({
      ok: true, request: { commands: [{ type: 'update', id: 'shape', changes }] },
    })
    expect(validateAgentProposal(context, { kind: 'style', updates: [{ ref: 'o2', changes }] })).toMatchObject({
      ok: false, code: 'out-of-scope',
    })
  })

  it('recognizes a hex stroke, English color names and transparent fill', () => {
    const parsed = styleFromInstruction(style('stroke #392818, fill transparent').request)
    expect(parsed?.updates[0].changes).toEqual({ stroke: '#392818', fill: 'transparent' })
    expect(styleFromInstruction(style('stroke purple').request)?.updates[0].changes).toEqual({ stroke: '#7e22ce' })
  })

  it('asks for clarification for unsupported operations, negative widths and mixed fill targets', () => {
    for (const instruction of ['删除再改红色', '线宽 -5，改成红色', '改红色和绿色', '只改第一条为蓝色', '改为白色，不加粗', '取消虚线', '别用虚线', '查询这条是不是白色']) {
      expect(styleFromInstruction(style(instruction).request)).toBeUndefined()
    }
    expect(styleFromInstruction(style('填充红色', ['shape', 'other']).request)).toBeUndefined()
  })
})

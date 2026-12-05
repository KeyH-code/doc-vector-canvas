import { describe, expect, it } from 'vitest'
import { defaultFlowPlacement, flowFromText, layoutFlow, requestsFlowDiagram } from '../../src/agent/flowDiagram'
import { applyCommands } from '../../src/core/commands'

const area = { left: 50, top: 50, width: 450, height: 410 }

describe('editable Agent flow', () => {
  it('builds connected native objects from a sequence or a branching graph', () => {
    expect(flowFromText('处理流程\n1. 输入\n2. 处理\n3. 输出\n附注')).toMatchObject({ nodes: ['输入', '处理', '输出'] })
    const graph = { kind: 'flow', nodes: ['Entry', 'Low', 'High', 'Done'], edges: [[0, 1], [0, 2], [1, 3], [2, 3]] }
    const commands = layoutFlow(graph, area)
    if (typeof commands === 'string') throw new Error(commands)
    const result = applyCommands({ id: 'page', objects: [] }, commands)
    if (!result.ok) throw new Error(result.code)
    expect(result.scene.objects.filter(object => object.type === 'arrow')).toHaveLength(4)
    expect(result.scene.objects.filter(object => object.type === 'text')).toHaveLength(4)
    expect(new Set(result.scene.objects.map(object => object.id)).size).toBe(12)
  })

  it('recognizes drawing requests and keeps isolated supplied nodes without inventing arrows', () => {
    expect(requestsFlowDiagram('进行流程图编写')).toBe(true)
    expect(requestsFlowDiagram('不要进行流程图编写')).toBe(false)
    expect(requestsFlowDiagram('如何编写流程图？')).toBe(false)
    expect(requestsFlowDiagram('解释这个流程')).toBe(false)
    const diagram = { kind: 'flow', nodes: ['源程序字符流', '词法分析器', '词素序列', '词法单元输出', '符号表'],
      edges: [[0, 1], [1, 2], [2, 3]] }
    const commands = layoutFlow(diagram, defaultFlowPlacement({ width: 200, height: 300 }))
    if (typeof commands === 'string') throw new Error(commands)
    expect(commands.filter(({ object }) => object.type === 'arrow')).toHaveLength(3)
    expect(commands.filter(({ object }) => object.type === 'text')).toHaveLength(5)
  })

  it('rejects invalid arrows, cycles and regions with too little space', () => {
    for (const edges of [[[0, 4]], [[0, 1], [1, 0]], [[0, 1], [0, 1]], [[0, 0]]]) {
      expect(layoutFlow({ kind: 'flow', nodes: ['Start', 'End'], edges }, area)).toBe('invalid')
    }
    expect(layoutFlow(flowFromText('Start → End'), { ...area, width: 80, height: 45 })).toBe('space')
  })
})

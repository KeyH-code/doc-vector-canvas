import { describe, expect, it } from 'vitest'
import { buildAgentContext, type AgentInteraction } from '../../src/agent/selectionContext'
import { graphFixture } from '../fixtures/documents/sceneGraphFixture'
import type { CanvasScene } from '../../src/core/scene'

const page = { projectId: 'e8-demo', pageId: 'p2' }
const mark = (objectIds: readonly string[], text = '改成蓝色虚线'): AgentInteraction => ({ address: page, objectIds, text })
const selection = [mark(['incoming', 'main']), mark(['crossing'], '第三条表示什么？')]

describe('A1 · 模型上下文', () => {
  it('投影当前页选区、样式与显式端点绑定，问题对象和相关对象均不可写', () => {
    const result = buildAgentContext(graphFixture(), page, selection, '')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.code)
    const { connections, ...request } = result.context.request
    expect(JSON.parse(JSON.stringify(request))).toEqual({ instruction: '', interactions: [
      { text: '改成蓝色虚线', refs: ['o1', 'o2'] }, { text: '第三条表示什么？', refs: ['o3'] },
    ], objects: [
      { ref: 'o1', type: 'arrow', style: { stroke: '#243f70', strokeWidth: 3, strokeStyle: 'solid' } },
      { ref: 'o2', type: 'arrow', style: { stroke: '#243f70', strokeWidth: 3, strokeStyle: 'solid' } },
      { ref: 'o3', type: 'line', style: { stroke: '#998877', strokeWidth: 1, strokeStyle: 'solid' } },
    ] })
    expect(result.context.writableRefs).toEqual(['o1', 'o2'])
    expect(connections?.links.map(link => [link.ref, link.start.binding?.ref, link.end.binding?.ref])).toEqual([
      ['o1', 'r1', 'r2'], ['o2', 'r2', 'r3'], ['r4', 'o2', undefined],
    ])
    expect(connections?.links[0]).toEqual({
      ref: 'o1',
      start: { x: 100, y: 61, binding: { ref: 'r1', kind: 'edge', edge: 2, t: .5 } },
      end: { x: 100, y: 124, binding: { ref: 'r2', kind: 'edge', edge: 0, t: .5 } },
    })
    expect(connections?.links[2].end.binding).toBeNull()
    expect(connections?.objects.find(node => node.ref === 'o2')?.label).toBe('折线箭头 1')
    expect(JSON.stringify(connections)).not.toMatch(/"targetId"|incoming|crossing|draft|p2/)
  })

  it('从选中矩形读取直接连线，视觉相交和间接分支不会入包', () => {
    const result = buildAgentContext(graphFixture(), page, [], '这个矩形连接了哪些图元？', { styleIds: ['process'] })
    if (!result.ok) throw new Error(result.code)
    const graph = result.context.request.connections!
    expect(graph.links.map(link => link.ref)).toEqual(['r1', 'r3'])
    expect(graph.objects.map(object => object.label)).toEqual(['箭头 1', '矩形 1', '矩形 2', '折线箭头 1', '矩形 3'])
    expect(result.context.writableRefs).toEqual(['o1'])
  })

  it('同一图元重复交互复用别名，但保留各自指令与顺序', () => {
    const result = buildAgentContext(graphFixture(), page, [mark(['part'], '问一下'), mark(['part'])], '')
    if (!result.ok) throw new Error(result.code)
    expect(result.context.request.interactions).toEqual([{ text: '问一下', refs: ['o1'] }, { text: '改成蓝色虚线', refs: ['o1'] }])
    expect(result.context.request.objects).toEqual([{ ref: 'o1', type: 'rectangle', style: {
      stroke: '#355985', strokeWidth: 2, strokeStyle: 'solid', fill: '#e0eaf3',
    } }])
  })

  it('模型请求数据不能改写本地校验基准', () => {
    const result = buildAgentContext(graphFixture(), page, selection, '')
    if (!result.ok) throw new Error(result.code)
    Reflect.set(result.context.request.objects[0].style, 'stroke', '#ffffff')
    expect(result.context.targets[0].style.stroke).toBe('#243f70')
  })

  it('对话直接提问或补充文字不自动扩大改图权限', () => {
    const question = buildAgentContext(graphFixture(), page, [], '如何画箭头？')
    const ambiguous = buildAgentContext(graphFixture(), page, selection, '先不要修改')
    expect(question).toMatchObject({ ok: true, context: { writableRefs: [], request: { objects: [] } } })
    expect(ambiguous).toMatchObject({ ok: true, context: { writableRefs: [] } })
  })

  it('指令说两条但标记实际有三条时，不把第三条也算进授权', () => {
    expect(buildAgentContext(graphFixture(), page, [mark(['incoming', 'main', 'crossing'], '把这两条改成蓝色虚线')], ''))
      .toMatchObject({ ok: true, context: { writableRefs: [] } })
  })

  it.each([
    [[mark([])], '', 'invalid-selection'],
    [[mark(['incoming', 'never-here'])], '', 'unknown-object'],
    [[mark(['incoming', 'incoming'])], '', 'invalid-selection'],
    [[{ ...mark(['process']), address: { ...page, pageId: 'p1' } }], '', 'out-of-scope'],
    [[{ ...mark(['incoming']), address: { ...page, projectId: 'other' } }], '', 'out-of-scope'],
    [[mark(['incoming'], '   ')], '', 'invalid-instruction'],
    [[], ' ', 'invalid-instruction'],
    [[], '指'.repeat(1001), 'invalid-instruction'],
    [Array.from({ length: 5 }, () => mark(['incoming'])), '', 'limit-exceeded'],
  ] as const)('拒绝无效的交互范围或指令 $2', (marks, text, code) => {
    expect(buildAgentContext(graphFixture(), page, marks, text)).toEqual({ ok: false, code })
  })

  it('不串读同 ID 的另一页，也不静默缩小含图片的选区', () => {
    const base = graphFixture(), doc = base.document!, current = doc.pages[1]
    const image = { type: 'image', id: 'image', x: 1, y: 1, rotation: 0, width: 1, height: 1, assetId: 'sensitive-asset' } as const
    const text = { type: 'text', id: 'local-text', x: 1, y: 1, rotation: 0, fontSize: 16, fontFamily: 'Arial', color: '#000000', text: 'UNSELECTED' } as const
    const project: CanvasScene = { ...base, document: { ...doc, pages: [doc.pages[0], {
      ...current, scene: { ...current.scene, objects: [...current.scene.objects, image, text], images: [
        { id: 'sensitive-asset', mime: 'image/png', width: 1, height: 1, data: 'SENSITIVE_BYTES' },
      ] },
    }] } }
    const exact = buildAgentContext(project, page, selection, '')
    if (!exact.ok) throw new Error(exact.code)
    expect(JSON.stringify(exact.context.request)).not.toMatch(/UNSELECTED|SENSITIVE|SECOND BASE TEXT|local-text|sensitive-asset/)
    expect(buildAgentContext(project, page, [mark(['process'])], '')).toMatchObject({ ok: true,
      context: { request: { objects: [{ style: { fill: '#e0eaf3' } }] } } })
    expect(buildAgentContext(project, page, [mark(['incoming', 'image'])], '')).toEqual({ ok: false, code: 'unsupported-object' })
    expect(buildAgentContext(project, { ...page, pageId: null }, [], '问题')).toEqual({ ok: false, code: 'unknown-page' })
  })

  it('单画布用 null 页地址，图元总量超限在投影前拒绝', () => {
    const address = { projectId: 'standalone', pageId: null }
    const scene = graphFixture().document!.pages[1].scene
    const ids = Array.from({ length: 17 }, (_, i) => `arrow-${i}`)
    const project: CanvasScene = { id: 'standalone', objects: ids.map(id => ({ ...scene.objects[0], id })) }
    expect(buildAgentContext(project, address, [{ ...mark(ids.slice(0, 1)), address }], '')).toMatchObject({ ok: true })
    const marks = [ids.slice(0, 9), ids.slice(9)].map(objectIds => ({ ...mark(objectIds), address }))
    expect(buildAgentContext(project, address, marks, '')).toEqual({ ok: false, code: 'limit-exceeded' })
  })
})

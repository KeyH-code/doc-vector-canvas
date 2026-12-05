import type { SceneCommand } from '../core/commands'
import type { RectangleObject, TextObject } from '../core/scene'
import { hasExactKeys, isDataRecord } from '../core/scene'
import { textFrameSize } from '../core/connections'
import type { WorldBounds } from '../editor/viewport'

type NodeEdge = readonly [number, number]
type Flow = Readonly<{ kind: 'flow'; nodes: readonly string[]; edges: readonly NodeEdge[] }>

const maxNodes = 8
const maxLabelLength = 52

export function requestsFlowDiagram(instruction: string) {
  const text = instruction.trim()
  return /流程(?:示意|结构)?图/.test(text) && /画|生成|绘制|编写|制作|构建|做|转(?:为|成)|整理成/.test(text) &&
    !/(?:不要|不用|无需|别)[^，。！？;；]{0,12}(?:画|生成|绘制|制作|编写)|怎么(?:画|编写|制作)|如何(?:画|绘制|生成|编写)/.test(text)
}

export function defaultFlowPlacement(page: { width: number; height: number }): WorldBounds {
  const inset = Math.min(28, Math.min(page.width, page.height) * .05)
  return { left: inset, top: inset, width: page.width - inset * 2, height: page.height - inset * 2 }
}

export function flowFromText(text: string): Flow | undefined {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim())
  const numbered = /^\s*(?:(?:\d{1,2}|[一二三四五六七八])[.、:：)）]|第[一二三四五六七八1-8]步[:：]?|[-*•])\s*/
  const candidates: string[][] = []
  let list: string[] = []
  for (const line of lines) {
    if (numbered.test(line)) { list.push(line.replace(numbered, '')); continue }
    if (list.length > 1) candidates.push(list)
    list = []
    const chain = line.split(/\s*(?:→|->|⇒)\s*/)
    if (chain.length > 1) candidates.push(chain)
  }
  if (list.length > 1) candidates.push(list)
  if (candidates.length !== 1) return
  const [steps] = candidates
  const nodes = steps.map(step => step.trim())
  if (nodes.length < 2 || nodes.length > maxNodes || nodes.some(node => !node || node.length > maxLabelLength || /[\r\n]/.test(node))) return
  return { kind: 'flow', nodes, edges: nodes.slice(1).map((_, index) => [index, index + 1]) }
}

function parseFlow(input: unknown) {
  if (!isDataRecord(input) || !hasExactKeys(input, ['kind', 'nodes', 'edges']) || input.kind !== 'flow' ||
    !Array.isArray(input.nodes) || input.nodes.length < 2 || input.nodes.length > maxNodes ||
    !Array.isArray(input.edges) || input.edges.length < 1 || input.edges.length > 12) return
  const nodes = input.nodes.map(value => typeof value === 'string' ? value.trim() : '')
  if (nodes.some(value => !value || value.length > maxLabelLength || /[\x00-\x1f]/.test(value))) return
  const edges: NodeEdge[] = []
  const seen = new Set<string>()
  for (const edge of input.edges) {
    if (!Array.isArray(edge) || edge.length !== 2 || edge.some(index => !Number.isInteger(index) || index < 0 || index >= nodes.length)) return
    const [from, to] = edge as [number, number]
    const key = from + '→' + to
    if (from === to || seen.has(key)) return
    seen.add(key)
    edges.push([from, to])
  }
  return { nodes, edges }
}

function layersOf(count: number, edges: readonly NodeEdge[]) {
  const parents = Array.from({ length: count }, () => 0), ranks = Array.from({ length: count }, () => 0)
  for (const [, to] of edges) parents[to]++
  const queue = parents.flatMap((size, index) => size === 0 ? [index] : [])
  if (!queue.length) return
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]
    for (const [start, to] of edges) {
      if (start !== from) continue
      ranks[to] = Math.max(ranks[to], ranks[from] + 1)
      if (--parents[to] === 0) queue.push(to)
    }
  }
  if (queue.length !== count || edges.some(([from, to]) => ranks[to] !== ranks[from] + 1)) return
  return Array.from({ length: Math.max(...ranks) + 1 }, (_, layer) =>
    ranks.flatMap((rank, index) => layer === rank ? [index] : []))
}

function labelFor(node: RectangleObject, text: string): TextObject | undefined {
  for (const fontSize of [15, 13, 11]) {
    const label = { id: crypto.randomUUID(), type: 'text' as const, x: node.x, y: node.y, rotation: 0,
      fontFamily: 'Microsoft YaHei, sans-serif', fontSize, color: '#243f70', text: '' }
    const rows = ['']
    for (const char of Array.from(text)) {
      const last = rows.length - 1
      if (rows[last] && textFrameSize({ ...label, text: rows[last] + char }).width > node.width - 20) rows.push(char.trimStart())
      else rows[last] += char
    }
    label.text = rows.join('\n').trim()
    const measured = textFrameSize(label)
    if (label.text && measured.width <= node.width - 14 && measured.height <= node.height - 10) return label
  }
}

export function layoutFlow(input: unknown, area: WorldBounds): readonly Extract<SceneCommand, { type: 'create' }>[] | 'invalid' | 'space' {
  const flow = parseFlow(input)
  if (!flow) return 'invalid'
  const layers = layersOf(flow.nodes.length, flow.edges)
  if (!layers) return 'invalid'
  const columns = Math.max(...layers.map(layer => layer.length))
  const margin = 8, gap = 22
  for (const horizontal of [area.width >= area.height, area.width < area.height]) {
    const across = horizontal ? layers.length : columns, down = horizontal ? columns : layers.length
    const width = Math.min(190, (area.width - margin * 2 - (across - 1) * gap) / across)
    const height = Math.min(72, (area.height - margin * 2 - (down - 1) * gap) / down)
    if (width < 62 || height < 30) continue
    const nodes: RectangleObject[] = []
    for (const [level, layer] of layers.entries()) for (const [position, index] of layer.entries()) {
      const along = level - (layers.length - 1) / 2, cross = position - (layer.length - 1) / 2
      nodes[index] = { id: crypto.randomUUID(), type: 'rectangle', rotation: 0,
        x: area.left + area.width / 2 + (horizontal ? along : cross) * (width + gap),
        y: area.top + area.height / 2 + (horizontal ? cross : along) * (height + gap),
        width, height, fill: '#f1f6ff', stroke: '#5371a6', strokeWidth: 1.5 }
    }
    const labels = nodes.map((node, index) => labelFor(node, flow.nodes[index]))
    if (!labels.every(label => label !== undefined)) continue
    const arrows = flow.edges.map(([from, to]) => {
      const a = nodes[from], b = nodes[to]
      const start = { x: a.x + (horizontal ? a.width / 2 : 0), y: a.y + (horizontal ? 0 : a.height / 2) }
      const end = { x: b.x - (horizontal ? b.width / 2 : 0), y: b.y - (horizontal ? 0 : b.height / 2) }
      return { id: crypto.randomUUID(), type: 'arrow' as const, rotation: 0, stroke: '#5371a6', strokeWidth: 2,
        x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, dx: end.x - start.x, dy: end.y - start.y,
        startBinding: { targetId: a.id, kind: 'edge' as const, edge: horizontal ? 1 : 2, t: .5 },
        endBinding: { targetId: b.id, kind: 'edge' as const, edge: horizontal ? 3 : 0, t: .5 } }
    })
    return [...nodes, ...arrows, ...labels].map(object => ({ type: 'create', object }))
  }
  return 'space'
}

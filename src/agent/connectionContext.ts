import { connectionResolver, indexObjects, isConnector, type EndpointBinding } from '../core/connections'
import { boxTypes, type ScenePoint } from '../core/geometry'
import { objectNames } from '../core/objectNames'
import { hasExactKeys, isDataRecord, type CanvasObject } from '../core/scene'
import { explicitConnections } from '../core/sceneGraph'

type Binding = Omit<Extract<EndpointBinding, { kind: 'edge' }>, 'targetId'> & { ref: string } |
  Omit<Extract<EndpointBinding, { kind: 'ellipse' }>, 'targetId'> & { ref: string } |
  Omit<Extract<EndpointBinding, { kind: 'path' }>, 'targetId'> & { ref: string }
type GraphEndpoint = ScenePoint & { binding: Binding | null }
type NamedObject = { ref: string; type: CanvasObject['type']; label: string; text?: string }
type GraphLink = { ref: string; start: GraphEndpoint; end: GraphEndpoint }
export type AgentConnections = Readonly<{ objects: readonly NamedObject[]; links: readonly GraphLink[]; truncated: boolean }>

const maxLinks = 16
const maxText = 64
const objectTypes = new Set<string>([...boxTypes, 'line', 'arrow', 'stroke', 'text', 'image'])

export function projectAgentConnections(objects: readonly CanvasObject[], selected: ReadonlyMap<string, string>): AgentConnections | undefined {
  if (!selected.size) return
  const ids = new Set(explicitConnections(objects).flatMap(({ connectorId, targetId }) =>
    selected.has(connectorId) || selected.has(targetId) ? [connectorId] : []))
  if (!ids.size) return

  const lookup = indexObjects(objects), resolver = connectionResolver(lookup), names = objectNames(objects)
  const named = new Map<string, NamedObject>()
  let related = 0
  function name(object: CanvasObject) {
    const existing = named.get(object.id)
    if (existing) return existing.ref
    const ref = selected.get(object.id) ?? 'r' + ++related
    named.set(object.id, { ref, type: object.type, label: names.get(object.id)!,
      ...(object.type === 'text' ? { text: object.text.trim().slice(0, maxText) } : {}) })
    return ref
  }

  const links: GraphLink[] = []
  const orderedIds = [...ids].sort((a, b) => Number(selected.has(b)) - Number(selected.has(a)))
  for (const id of orderedIds) {
    if (links.length === maxLinks) break
    const line = lookup.get(id)
    if (!line || !isConnector(line)) continue
    const points = resolver.strict(line)
    if (!points) continue
    const ref = name(line)
    function endpoint({ x, y }: ScenePoint, binding?: EndpointBinding) {
      const point = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) }
      if (!binding) return { ...point, binding: null }
      const { targetId, ...anchor } = binding
      return { ...point, binding: { ...anchor, ref: name(lookup.get(targetId)!) } }
    }
    links.push({ ref, start: endpoint(points.start, line.startBinding), end: endpoint(points.end, line.endBinding) })
  }
  if (links.length) return { objects: [...named.values()], links, truncated: ids.size > links.length }
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validBinding(value: unknown): value is Binding {
  if (!isDataRecord(value) || typeof value.ref !== 'string') return false
  if (value.kind === 'ellipse') return hasExactKeys(value, ['ref', 'kind', 'angle']) && finite(value.angle)
  if (value.kind !== 'edge' && value.kind !== 'path') return false
  const field = value.kind === 'edge' ? 'edge' : 'segment', index = value[field]
  return hasExactKeys(value, ['ref', 'kind', field, 't']) && typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 &&
    finite(value.t) && value.t >= 0 && value.t <= 1
}

export function validAgentConnections(value: unknown, selected: ReadonlyMap<string, string>): value is AgentConnections {
  if (!isDataRecord(value) || !hasExactKeys(value, ['objects', 'links', 'truncated']) ||
      !Array.isArray(value.objects) || value.objects.length > maxLinks * 3 ||
      !Array.isArray(value.links) || !value.links.length || value.links.length > maxLinks || typeof value.truncated !== 'boolean') return false
  const known = new Map<string, string>()
  for (const object of value.objects) {
    if (!isDataRecord(object) || typeof object.ref !== 'string' || typeof object.type !== 'string' || !objectTypes.has(object.type) ||
      !hasExactKeys(object, object.type === 'text' ? ['ref', 'type', 'label', 'text'] : ['ref', 'type', 'label']) ||
      typeof object.label !== 'string' || !object.label || object.label.length > 40 || known.has(object.ref) ||
      (object.type === 'text' && (typeof object.text !== 'string' || object.text.length > maxText))) return false
    if (selected.has(object.ref) ? selected.get(object.ref) !== object.type : !/^r(?:[1-9]|[1-3][0-9]|4[0-8])$/.test(object.ref)) return false
    known.set(object.ref, object.type)
  }

  const seenLinks = new Set<string>(), used = new Set<string>()
  for (const link of value.links) {
    if (!isDataRecord(link) || !hasExactKeys(link, ['ref', 'start', 'end']) || typeof link.ref !== 'string' || seenLinks.has(link.ref) ||
      (known.get(link.ref) !== 'line' && known.get(link.ref) !== 'arrow')) return false
    seenLinks.add(link.ref)
    used.add(link.ref)
    let inScope = selected.has(link.ref), bound = false
    for (const endpoint of [link.start, link.end]) {
      if (!isDataRecord(endpoint) || !hasExactKeys(endpoint, ['x', 'y', 'binding']) || !finite(endpoint.x) || !finite(endpoint.y)) return false
      if (endpoint.binding === null) continue
      if (!validBinding(endpoint.binding) || endpoint.binding.ref === link.ref || !known.has(endpoint.binding.ref)) return false
      bound = true
      inScope ||= selected.has(endpoint.binding.ref)
      used.add(endpoint.binding.ref)
    }
    if (!bound || !inScope) return false
  }
  return known.size === used.size
}

export function describeAgentConnections(graph: AgentConnections) {
  const named = new Map(graph.objects.map(object => [object.ref, object]))
  function label(ref: string) {
    const object = named.get(ref)!
    return object.text ? object.label + '「' + object.text + '」' : object.label
  }
  const lines = graph.links.slice(0, 5).map(link => {
    const start = link.start.binding ? label(link.start.binding.ref) : '自由端'
    const end = link.end.binding ? label(link.end.binding.ref) : '自由端'
    return named.get(link.ref)?.type === 'arrow'
      ? label(link.ref) + '：' + start + ' → ' + end
      : label(link.ref) + '：起点 ' + start + '，终点 ' + end + '（无箭头方向）'
  })
  if (graph.truncated || graph.links.length > lines.length) lines.push('还有其他连接，缩小选区可以逐一查看。')
  return '显式端点绑定：\n' + lines.join('\n')
}

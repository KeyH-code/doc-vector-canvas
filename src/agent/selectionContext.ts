import type { WorldBounds } from '../editor/viewport'
import type { CanvasObject, CanvasScene, StrokeStyle } from '../core/scene'
import { projectAgentConnections, type AgentConnections } from './connectionContext'
import { locateScene, type SceneAddress } from '../core/sceneGraph'

const maxInteractions = 4
const maxObjects = 16
const maxInstruction = 1000

type Styleable = Exclude<CanvasObject, { type: 'text' | 'image' | 'stroke' }>
export function isAgentStyleable(object: CanvasObject): object is Styleable {
  return object.type !== 'text' && object.type !== 'image' && object.type !== 'stroke'
}
export type AgentStyle = Readonly<{ stroke: string; strokeWidth: number; strokeStyle: StrokeStyle; fill?: string }>
export type AgentInteraction = Readonly<{ address: SceneAddress; objectIds: readonly string[]; text: string }>
type ModelObject = Readonly<{ ref: string; type: Styleable['type']; style: AgentStyle }>
export type AgentModelRequest = Readonly<{
  instruction: string
  interactions: readonly Readonly<{ text: string; refs: readonly string[] }>[]
  objects: readonly ModelObject[]
  connections?: AgentConnections
  historySelection?: readonly string[]
  sourceText?: string
  mode?: 'diagram' | 'style'
}>

export type AgentContext = Readonly<{
  address: SceneAddress
  request: AgentModelRequest
  targets: readonly (ModelObject & Readonly<{ id: string }>)[]
  writableRefs: readonly string[]
  placement?: WorldBounds
}>

type ContextError = 'unknown-page' | 'out-of-scope' | 'unknown-object' | 'unsupported-object' |
  'invalid-selection' | 'invalid-instruction' | 'limit-exceeded' | 'mixed-targets'
type ContextResult = { ok: true; context: AgentContext } | { ok: false; code: ContextError }

/** A1 recognizes only explicit demo instructions; supplemental text is not interpreted as permission. */
export function demoStyleTargets(request: AgentModelRequest): readonly string[] {
  if (request.instruction || request.sourceText) return []
  const edit = request.interactions.filter(({ text, refs }) =>
    text === '改成蓝色虚线' || (text === '把这两条改成蓝色虚线' && refs.length === 2))
  return [...new Set(edit.flatMap(({ refs }) => refs))]
}

type ContextOptions = Readonly<{ historyIds?: readonly string[]; sourceText?: string; placement?: WorldBounds; styleIds?: readonly string[] }>

export function buildAgentContext(project: CanvasScene, address: SceneAddress, marks: readonly AgentInteraction[], instruction: string,
  { historyIds = [], sourceText, placement, styleIds = [] }: ContextOptions = {}): ContextResult {
  const located = locateScene(project, address)
  if (!located) return { ok: false, code: 'unknown-page' }
  if ([historyIds.length > 0, marks.length > 0, !!sourceText, styleIds.length > 0].filter(Boolean).length > 1) {
    return { ok: false, code: 'mixed-targets' }
  }
  if (marks.length > maxInteractions) return { ok: false, code: 'limit-exceeded' }
  if (instruction.length > maxInstruction || (!instruction.trim() && ((!marks.length && !historyIds.length && !sourceText) || styleIds.length > 0))) return { ok: false, code: 'invalid-instruction' }

  const targets = new Map<string, AgentContext['targets'][number]>()
  const interactions: { text: string; refs: string[] }[] = []
  const chosenIds = historyIds.length ? historyIds : styleIds
  const inputs = chosenIds.length ? [{ address, objectIds: chosenIds, text: 'selection' }] : marks
  for (const mark of inputs) {
    if (mark.address.projectId !== address.projectId || mark.address.pageId !== address.pageId) return { ok: false, code: 'out-of-scope' }
    if (!mark.text.trim() || mark.text.length > maxInstruction) return { ok: false, code: 'invalid-instruction' }
    if (mark.objectIds.length > maxObjects) return { ok: false, code: 'limit-exceeded' }
    if (!mark.objectIds.length || new Set(mark.objectIds).size !== mark.objectIds.length) return { ok: false, code: 'invalid-selection' }
    const refs: string[] = []
    for (const id of mark.objectIds) {
      const existing = targets.get(id)
      if (existing) { refs.push(existing.ref); continue }
      if (targets.size === maxObjects) return { ok: false, code: 'limit-exceeded' }
      const object = located.scene.objects.find(item => item.id === id)
      if (!object) return { ok: false, code: 'unknown-object' }
      if (!isAgentStyleable(object)) return { ok: false, code: 'unsupported-object' }
      const ref = `o${targets.size + 1}`
      targets.set(id, { id, ref, type: object.type, style: { stroke: object.stroke, strokeWidth: object.strokeWidth,
        strokeStyle: object.strokeStyle ?? 'solid', ...('fill' in object ? { fill: object.fill } : {}) } })
      refs.push(ref)
    }
    interactions.push({ text: mark.text.trim(), refs })
  }
  const local = [...targets.values()]
  const connections = projectAgentConnections(located.scene.objects, new Map(local.map(({ id, ref }) => [id, ref])))
  const request: AgentModelRequest = { instruction: instruction.trim(), interactions: chosenIds.length ? [] : interactions,
    ...(historyIds.length ? { historySelection: interactions[0].refs } : {}),
    ...(sourceText ? { sourceText } : {}),
    ...(connections ? { connections } : {}),
    ...(sourceText && placement ? { mode: 'diagram' as const } : {}),
    ...(styleIds.length ? { mode: 'style' as const } : {}),
    objects: local.map(({ ref, type, style }) => ({ ref, type, style: { ...style } })) }
  return { ok: true, context: { address: { ...address }, targets: local, writableRefs: styleIds.length ? local.map(({ ref }) => ref) : demoStyleTargets(request), request, placement: sourceText ? placement : undefined } }
}

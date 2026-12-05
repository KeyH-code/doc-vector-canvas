import type { WorldBounds } from '../editor/viewport'
import type { SceneHistory } from '../core/history'
import { createLocalEditGrant, submitLocalEdit } from '../core/localSceneAccess'
import type { CanvasScene } from '../core/scene'
import { locateScene } from '../core/sceneGraph'
import type { AgentEditRequest } from './proposal'
import type { AgentContext } from './selectionContext'

export type AgentPreview = Readonly<{
  before: CanvasScene
  after: CanvasScene
  writtenIds: readonly string[]
  createdIds?: readonly string[]
  placement?: WorldBounds
  derivedConnectorIds: readonly string[]
}>

type Submission = ReturnType<typeof submitLocalEdit>
type PreviewResult = Readonly<{ ok: true; view: AgentPreview; keep: (current: SceneHistory) => Submission }> |
  Extract<Submission, { ok: false }> | { ok: false; code: 'no-changes' }
type EditScope = Readonly<{ preview: (request: AgentEditRequest) => PreviewResult }>

/** The grant lives only in this trusted closure, never in a provider request or a view. */
export function createAgentEditScope(history: SceneHistory, context: AgentContext): EditScope | undefined {
  const before = locateScene(history.scene, context.address)?.scene
  if (!before || (!context.placement && !context.writableRefs.length)) return
  const writableIds = context.targets.filter(({ ref }) => context.writableRefs.includes(ref)).map(({ id }) => id)
  const grant = createLocalEditGrant(history, context.address, writableIds, !!context.placement)
  if (!grant) return
  return { preview(request) {
    const batch = structuredClone(request)
    const candidate = submitLocalEdit(history, grant, batch)
    if (!candidate.ok) return candidate
    if (candidate.history === history) return { ok: false, code: 'no-changes' }
    const after = locateScene(candidate.history.scene, batch)!.scene
    const createdIds = batch.commands.flatMap(command => command.type === 'create' ? [command.object.id] : [])
    return { ok: true, view: { before, after, ...(createdIds.length ? { createdIds, placement: context.placement } : {}), writtenIds: candidate.writtenIds, derivedConnectorIds: candidate.derivedConnectorIds },
      keep: current => submitLocalEdit(current, grant, batch) }
  } }
}

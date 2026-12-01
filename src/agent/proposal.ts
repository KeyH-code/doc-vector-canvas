import type { ObjectChanges, SceneCommand } from '../core/commands'
import { hasExactKeys, isDataRecord, type StrokeStyle } from '../core/scene'
import type { SceneAddress } from '../core/sceneGraph'
import { layoutFlow } from './flowDiagram'
import type { AgentContext, AgentStyle } from './selectionContext'

type StyleChanges = Pick<ObjectChanges, 'stroke' | 'fill' | 'strokeWidth' | 'strokeStyle'>
type Update = Extract<SceneCommand, { type: 'update' }>
export type AgentEditRequest = SceneAddress & Readonly<{ commands: readonly (Update | Extract<SceneCommand, { type: 'create' }>)[] }>
export type AgentProposalError = 'invalid-response' | 'out-of-scope' | 'no-changes' | 'placement-too-small'
type ProposalResult = { ok: true; request: AgentEditRequest } | { ok: false; code: AgentProposalError }

const color = (value: unknown): value is string => typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
const lineStyle = (value: unknown): value is StrokeStyle => value === 'solid' || value === 'dashed'

function normalizeChanges(input: unknown, previous: AgentStyle): StyleChanges | undefined {
  if (!isDataRecord(input) || !Object.keys(input).length) return
  const changes: StyleChanges = {}
  for (const [field, value] of Object.entries(input)) {
    switch (field) {
      case 'stroke':
      case 'fill': {
        if (field === 'fill' && previous.fill === undefined) return
        if (!color(value) && !(field === 'fill' && value === 'transparent')) return
        const next = value.toLowerCase()
        if (next !== previous[field]?.toLowerCase()) changes[field] = next
        break
      }
      case 'strokeWidth':
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 96) return
        if (value !== previous.strokeWidth) changes.strokeWidth = value
        break
      case 'strokeStyle':
        if (!lineStyle(value)) return
        if (value !== previous.strokeStyle) changes.strokeStyle = value
        break
      default: return
    }
  }
  return changes
}

/** No command is exposed until every entry in the untrusted reply has been validated. */
export function validateAgentProposal(context: AgentContext, input: unknown): ProposalResult {
  const fail = (code: AgentProposalError): ProposalResult => ({ ok: false, code })
  if (context.placement) {
    const commands = layoutFlow(input, context.placement)
    if (commands === 'invalid') return fail('invalid-response')
    if (commands === 'space') return fail('placement-too-small')
    return { ok: true, request: { ...context.address, commands } }
  }
  if (!isDataRecord(input) || !hasExactKeys(input, ['kind', 'updates']) || input.kind !== 'style' ||
    !Array.isArray(input.updates) || input.updates.length > context.targets.length) return fail('invalid-response')
  const commands: Update[] = [], seen = new Set<string>()
  for (const item of input.updates) {
    if (!isDataRecord(item) || !hasExactKeys(item, ['ref', 'changes']) || typeof item.ref !== 'string' || seen.has(item.ref)) {
      return fail('invalid-response')
    }
    seen.add(item.ref)
    const target = context.targets.find(({ ref }) => ref === item.ref)
    if (!target || !context.writableRefs.includes(item.ref)) return fail('out-of-scope')
    const changes = normalizeChanges(item.changes, target.style)
    if (!changes) return fail('invalid-response')
    if (Object.keys(changes).length) commands.push({ type: 'update', id: target.id, changes })
  }
  return commands.length ? { ok: true, request: { ...context.address, commands } } : fail('no-changes')
}

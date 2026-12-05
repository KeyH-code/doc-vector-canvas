import type { WorldBounds } from '../editor/viewport'
import { AgentApiError } from './deepSeekSource'
import type { SceneHistory } from '../core/history'
import type { SceneAddress } from '../core/sceneGraph'
import { createAgentEditScope, type AgentPreview } from './editProposal'
import { maxAgentSourceLength, type SourceReference } from './sourceReference'
import { streamLocalAgent } from './localSimulator'
import { consumeAgentStream } from './replyStream'
import { buildAgentContext, type AgentContext, type AgentInteraction, type AgentModelRequest } from './selectionContext'

export type AgentEditorContext = Readonly<{
  history: SceneHistory
  address: SceneAddress
  projectGeneration: number
  selection: readonly string[]
  blocked: boolean
}>

type DraftScope = Pick<AgentInteraction, 'address' | 'objectIds'>
export type AgentDraft = AgentInteraction & Readonly<{ number: number }>
export type AgentTurn = Readonly<{
  id: number
  mode: 'local' | 'deepseek'
  instruction: string
  marks: readonly AgentDraft[]
  history?: DraftScope
  style?: DraftScope
  source?: SourceReference
  text: string
  status: 'streaming' | 'complete' | 'preview' | 'kept' | 'discarded' | 'cancelled' | 'failed'
  error?: string
}>
export type AgentInteractionState = Readonly<{
  quick?: DraftScope
  drafts: readonly AgentDraft[]
  turns: readonly AgentTurn[]
  historyIds?: readonly string[]
  styleIds?: readonly string[]
  source?: SourceReference
  placement?: WorldBounds
  preview?: Readonly<{ turnId: number; view: AgentPreview }>
}>

type Source = (request: AgentModelRequest, signal: AbortSignal) => AsyncIterable<unknown>
export type AgentOnlineReview = Readonly<{ payload: string }>
export function conversationObjects(turns: readonly AgentTurn[], address: SceneAddress) {
  const entries = new Map<string, { id: string; turns: number[] }>()
  for (const [index, turn] of turns.entries()) for (const mark of turn.marks) {
    if (mark.address.pageId !== address.pageId || mark.address.projectId !== address.projectId) continue
    for (const id of mark.objectIds) {
      const item = entries.get(id) ?? { id, turns: [] }
      if (item.turns.at(-1) !== index + 1) item.turns.push(index + 1)
      entries.set(id, item)
    }
  }
  return [...entries.values()]
}

type Scope = NonNullable<ReturnType<typeof createAgentEditScope>>
type Candidate = Extract<ReturnType<Scope['preview']>, { ok: true }>

const success = { ok: true } as const
const fail = <Code extends string>(code: Code) => ({ ok: false, code } as const)
const sameSelection = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(id => b.includes(id))

/** Lives with one editor. Only that editor can publish a returned history after Keep. */
export function createAgentInteraction(initial: AgentEditorContext, onChange: (state: AgentInteractionState) => void,
  stream: Source = streamLocalAgent) {
  let current = initial
  let state: AgentInteractionState = { drafts: [], turns: [] }
  let draftNumber = 0, turnNumber = 0
  let active: { turnId: number; abort: AbortController } | undefined
  let candidate: Candidate | undefined
  let online: { review: AgentOnlineReview; context: AgentContext; marks: readonly AgentDraft[] } | undefined

  function publish(next: AgentInteractionState) {
    if (next === state) return
    state = next
    onChange(next)
  }

  function changeTurn(turnId: number, patch: Partial<Pick<AgentTurn, 'text' | 'status' | 'error'>>, next = state) {
    publish({ ...next, turns: next.turns.map(turn => turn.id === turnId ? { ...turn, ...patch } : turn) })
  }

  function invalidate(clearDrafts = false, clearHistory = clearDrafts) {
    const turnId = active?.turnId ?? state.preview?.turnId
    const abort = active?.abort
    active = candidate = undefined
    online = undefined
    abort?.abort()
    if (turnId === undefined && !state.quick && !(clearDrafts && (state.drafts.length || state.placement || state.styleIds)) && !(clearHistory && (state.historyIds?.length || state.source))) return
    const next = { ...state, quick: undefined, preview: undefined, drafts: clearDrafts ? [] : state.drafts,
      placement: clearDrafts ? undefined : state.placement, styleIds: clearDrafts ? undefined : state.styleIds,
      historyIds: clearHistory ? undefined : state.historyIds, source: clearHistory ? undefined : state.source }
    if (turnId === undefined) publish(next)
    else changeTurn(turnId, { status: 'cancelled' }, next)
  }

  function sync(next: AgentEditorContext) {
    const replaced = current.projectGeneration !== next.projectGeneration || current.address.projectId !== next.address.projectId
    const resetScope = current.history !== next.history || current.address.pageId !== next.address.pageId
    const interrupted = !sameSelection(current.selection, next.selection) || (!current.blocked && next.blocked)
    const pageChanged = current.address.pageId !== next.address.pageId
    current = next
    if (replaced) {
      invalidate(true)
      draftNumber = 0
      if (state.turns.length) publish({ drafts: [], turns: [] })
    } else if (resetScope || interrupted) {
      invalidate(resetScope, pageChanged)
      if (state.styleIds) publish({ ...state, styleIds: undefined })
    }
  }

  function beginDraft() {
    if (current.blocked) return fail('editor-busy')
    if (!current.selection.length) return fail('invalid-selection')
    const quick = { address: { ...current.address }, objectIds: [...current.selection] }
    online = undefined
    publish({ ...state, quick, styleIds: undefined })
    return success
  }

  function cancelDraft() {
    if (state.quick) publish({ ...state, quick: undefined })
  }

  function confirmDraft(text: string) {
    if (current.blocked) return fail('editor-busy')
    if (!state.quick) return fail('stale-context')
    const draft = { ...state.quick, number: draftNumber + 1, text }
    const drafts = [...state.drafts, draft]
    const built = buildAgentContext(current.history.scene, current.address, drafts, '')
    if (!built.ok) return fail(built.code)
    draftNumber++
    publish({ ...state, quick: undefined, drafts })
    return success
  }

  function removeDraft(number: number) {
    if (!state.drafts.some(draft => draft.number === number)) return
    online = undefined
    publish({ ...state, drafts: state.drafts.filter(draft => draft.number !== number) })
  }

  function toggleHistory(id: string) {
    if (current.blocked) return fail('editor-busy')
    const ids = state.historyIds ?? []
    const already = ids.includes(id)
    if (!already && !conversationObjects(state.turns, current.address).some(entry => entry.id === id)) return fail('unknown-object')
    if (!already && ids.length >= 16) return fail('limit-exceeded')
    online = undefined
    publish({ ...state, styleIds: undefined, historyIds: already ? ids.filter(item => item !== id) : [...ids, id] })
    return success
  }

  function attachSource(source?: SourceReference) {
    if (current.blocked) return fail('editor-busy')
    if (source && (source.address.projectId !== current.address.projectId || source.address.pageId !== current.address.pageId)) return fail('stale-context')
    if (source && (!source.text.trim() || source.text.length > maxAgentSourceLength)) return fail('source-length')
    invalidate()
    publish({ ...state, source, placement: undefined, styleIds: undefined })
    return success
  }

  function setPlacement(placement?: WorldBounds) {
    if (current.blocked) return fail('editor-busy')
    if (!state.source) return fail('source-empty')
    invalidate()
    publish({ ...state, placement })
    return success
  }

  function toggleStyle() {
    if (current.blocked || state.quick) return fail('editor-busy')
    if (state.styleIds?.length) {
      invalidate()
      publish({ ...state, styleIds: undefined })
      return success
    }
    if (!current.selection.length) return fail('invalid-selection')
    if (state.drafts.length) return fail('mixed-targets')
    const styleIds = [...current.selection]
    const checked = buildAgentContext(current.history.scene, current.address, [], '校验选区', { styleIds })
    if (!checked.ok) return fail(checked.code)
    invalidate()
    publish({ ...state, styleIds, source: undefined, placement: undefined, historyIds: undefined })
    return success
  }

  function buildContext(instruction: string) {
    return buildAgentContext(current.history.scene, current.address, state.drafts, instruction, {
      historyIds: state.historyIds, sourceText: state.source?.text, placement: state.placement, styleIds: state.styleIds,
    })
  }

  function send(instruction: string) {
    if (current.blocked || state.quick) return fail('editor-busy')
    const marks = state.drafts
    const built = buildContext(instruction)
    if (!built.ok) return fail(built.code)
    return startTurn(built.context, marks, 'local', stream)
  }

  function prepareOnline(instruction: string) {
    if (current.blocked || state.quick) return fail('editor-busy')
    const built = buildContext(instruction)
    if (!built.ok) return fail(built.code)
    const review = Object.freeze({ payload: JSON.stringify(built.context.request, null, 2) })
    online = { review, context: built.context, marks: state.drafts }
    return { ...success, review }
  }

  function cancelOnline(review: AgentOnlineReview) {
    if (online?.review === review) online = undefined
  }

  function sendOnline(review: AgentOnlineReview, provider: Source) {
    if (current.blocked || state.quick) return fail('editor-busy')
    const approved = online
    if (!approved || approved.review !== review || approved.marks !== state.drafts) return fail('stale-context')
    return startTurn(approved.context, approved.marks, 'deepseek', provider)
  }

  function startTurn(context: AgentContext, marks: readonly AgentDraft[], mode: AgentTurn['mode'], source: Source) {
    const style = state.styleIds?.length ? { address: context.address, objectIds: state.styleIds } : undefined
    const reference = state.source
    const history = state.historyIds?.length ? { address: context.address, objectIds: state.historyIds } : undefined
    const scope = createAgentEditScope(current.history, context)
    invalidate()
    const turnId = ++turnNumber, abort = new AbortController()
    const work = active = { turnId, abort }
    publish({ ...state, drafts: [], historyIds: undefined, placement: undefined, styleIds: undefined, turns: [...state.turns, {
      id: turnId, mode, instruction: context.request.instruction, marks, history, style, source: reference, text: '', status: 'streaming',
    }] })

    async function receive() {
      let text = ''
      try {
        if (active !== work) return
        const result = await consumeAgentStream(context, source(context.request, abort.signal), delta => {
          if (active === work) changeTurn(turnId, { text: (text += delta) })
        }, abort.signal)
        if (active !== work) return
        active = undefined
        if (!result.ok) { changeTurn(turnId, { status: 'failed', error: result.code }); return }
        if (!result.edit) { changeTurn(turnId, { status: 'complete' }); return }
        const prepared = scope?.preview(result.edit)
        if (!prepared?.ok) { changeTurn(turnId, { status: 'failed', error: prepared?.code ?? 'out-of-scope' }); return }
        candidate = prepared
        changeTurn(turnId, { status: 'preview' }, { ...state, preview: { turnId, view: prepared.view } })
      } catch (error) {
        if (active === work) active = undefined
        else if (abort.signal.aborted) return
        changeTurn(turnId, { status: 'failed', error: error instanceof AgentApiError ? error.code : 'stream-error' })
      }
    }
    return { ...success, done: receive() }
  }

  function discard(turnId: number) {
    if (state.preview?.turnId !== turnId) return
    candidate = undefined
    changeTurn(turnId, { status: 'discarded' }, { ...state, preview: undefined })
  }

  function keep(turnId: number) {
    if (!candidate || state.preview?.turnId !== turnId) return fail('stale-context')
    if (current.blocked) { invalidate(); return fail('editor-busy') }
    const result = candidate.keep(current.history)
    candidate = undefined
    const next = { ...state, preview: undefined }
    if (!result.ok) {
      changeTurn(turnId, { status: 'failed', error: result.code }, next)
      return fail(result.code)
    }
    changeTurn(turnId, { status: 'kept' }, next)
    return { ...success, history: result.history }
  }

  return { sync, attachSource, setPlacement, toggleStyle, toggleHistory, beginDraft, confirmDraft, cancelDraft, removeDraft, send, prepareOnline, cancelOnline, sendOnline, discard, keep,
    interrupt: () => invalidate(), close: () => invalidate(true) }
}

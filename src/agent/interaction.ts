import type { SceneHistory } from '../core/history'
import type { SceneAddress } from '../core/sceneGraph'
import { createAgentEditScope, type AgentPreview } from './editProposal'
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
  text: string
  status: 'streaming' | 'complete' | 'preview' | 'kept' | 'discarded' | 'cancelled' | 'failed'
  error?: string
}>
export type AgentInteractionState = Readonly<{
  quick?: DraftScope
  drafts: readonly AgentDraft[]
  turns: readonly AgentTurn[]
  preview?: Readonly<{ turnId: number; view: AgentPreview }>
}>

type Source = (request: AgentModelRequest, signal: AbortSignal) => AsyncIterable<unknown>
export type AgentOnlineReview = Readonly<{ payload: string }>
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

  function invalidate(clearDrafts = false) {
    const turnId = active?.turnId ?? state.preview?.turnId
    const abort = active?.abort
    active = candidate = undefined
    online = undefined
    abort?.abort()
    if (turnId === undefined && !state.quick && !(clearDrafts && state.drafts.length)) return
    const next = { ...state, quick: undefined, preview: undefined, drafts: clearDrafts ? [] : state.drafts }
    if (turnId === undefined) publish(next)
    else changeTurn(turnId, { status: 'cancelled' }, next)
  }

  function sync(next: AgentEditorContext) {
    const replaced = current.projectGeneration !== next.projectGeneration || current.address.projectId !== next.address.projectId
    const resetScope = current.history !== next.history || current.address.pageId !== next.address.pageId
    const interrupted = !sameSelection(current.selection, next.selection) || (!current.blocked && next.blocked)
    current = next
    if (replaced) {
      invalidate(true)
      draftNumber = 0
      if (state.turns.length) publish({ drafts: [], turns: [] })
    } else if (resetScope || interrupted) invalidate(resetScope)
  }

  function beginDraft() {
    if (current.blocked) return fail('editor-busy')
    if (!current.selection.length) return fail('invalid-selection')
    const quick = { address: { ...current.address }, objectIds: [...current.selection] }
    online = undefined
    publish({ ...state, quick })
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

  function send(instruction: string) {
    if (current.blocked || state.quick) return fail('editor-busy')
    const { address, history } = current
    const marks = state.drafts
    const built = buildAgentContext(history.scene, address, marks, instruction)
    if (!built.ok) return fail(built.code)
    return startTurn(built.context, marks, 'local', stream)
  }

  function prepareOnline(instruction: string) {
    if (current.blocked || state.quick) return fail('editor-busy')
    const built = buildAgentContext(current.history.scene, current.address, state.drafts, instruction)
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
    const scope = createAgentEditScope(current.history, context)
    invalidate()
    const turnId = ++turnNumber, abort = new AbortController()
    const work = active = { turnId, abort }
    publish({ ...state, drafts: [], turns: [...state.turns, {
      id: turnId, mode, instruction: context.request.instruction, marks, text: '', status: 'streaming',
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
      } catch {
        if (active === work) active = undefined
        else if (abort.signal.aborted) return
        changeTurn(turnId, { status: 'failed', error: 'stream-error' })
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

  return { sync, beginDraft, confirmDraft, cancelDraft, removeDraft, send, prepareOnline, cancelOnline, sendOnline, discard, keep,
    interrupt: () => invalidate(), close: () => invalidate(true) }
}

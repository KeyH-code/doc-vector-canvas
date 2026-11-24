import { hasExactKeys, isDataRecord } from '../core/scene'
import { validateAgentProposal, type AgentEditRequest, type AgentProposalError } from './proposal'
import type { AgentContext } from './selectionContext'

export type AgentStreamEvent = Readonly<{ kind: 'text-delta'; text: string }> |
  Readonly<{ kind: 'complete'; proposal?: unknown }>
type StreamResult = { ok: true; text: string; edit?: AgentEditRequest } |
  { ok: false; code: AgentProposalError | 'stream-error' | 'cancelled' }
const maxReplyText = 1200

/** Stream plain text, withhold all drawing commands until the stream has ended normally. */
export async function consumeAgentStream(context: AgentContext, events: AsyncIterable<unknown>, onText: (delta: string) => void,
  signal?: AbortSignal): Promise<StreamResult> {
  const invalid = { ok: false, code: 'invalid-response' } as const
  const cancelled = { ok: false, code: 'cancelled' } as const
  if (signal?.aborted) return cancelled
  let text = '', complete = false, hasProposal = false, proposal: unknown
  try {
    for await (const event of events) {
      if (signal?.aborted) return cancelled
      if (complete || !isDataRecord(event)) return invalid
      if (event.kind === 'text-delta' && hasExactKeys(event, ['kind', 'text']) &&
        typeof event.text === 'string' && event.text.length > 0 && text.length + event.text.length <= maxReplyText) {
        text += event.text
        onText(event.text)
        if (signal?.aborted) return cancelled
      } else if (event.kind === 'complete') {
        hasProposal = hasExactKeys(event, ['kind', 'proposal'])
        if (!hasProposal && !hasExactKeys(event, ['kind'])) return invalid
        proposal = event.proposal
        complete = true
      } else return invalid
    }
  } catch {
    return signal?.aborted ? cancelled : { ok: false, code: 'stream-error' }
  }
  if (signal?.aborted) return cancelled
  if (!complete) return invalid
  if (!hasProposal) return text.trim() ? { ok: true, text } : invalid
  const result = validateAgentProposal(context, proposal)
  return result.ok ? { ok: true, text, edit: result.request } : result
}

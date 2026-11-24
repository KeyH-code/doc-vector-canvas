/** Match a UTF-8 line protocol across arbitrary transport chunks; reject overlong or truncated streams. */
export async function* streamLines(source: ReadableStream<Uint8Array>, limit: number, signal?: AbortSignal) {
  const reader = source.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = '', received = 0, ended = false
  try {
    while (true) {
      signal?.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) { ended = true; break }
      signal?.throwIfAborted()
      received += value.byteLength
      if (received > limit) throw new Error('stream-too-large')
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop()!
      for (const line of lines) yield line.endsWith('\r') ? line.slice(0, -1) : line
    }
    if (pending + decoder.decode()) throw new Error('truncated-line')
  } finally {
    if (!ended) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

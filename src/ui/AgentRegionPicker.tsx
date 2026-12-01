import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { ScenePoint } from '../core/geometry'

export function AgentRegionPicker({ label, onPick, onCancel }: {
  label: string; onPick: (start: ScenePoint, end: ScenePoint) => void; onCancel: () => void
}) {
  const layer = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; start: ScenePoint }>(undefined)
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number }>()
  useLayoutEffect(() => { layer.current?.focus({ preventScroll: true }) }, [])

  function point(event: PointerEvent) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)) }
  }

  return <div ref={layer} className="agent-region-picker" role="group" tabIndex={0} aria-label={label} onKeyDown={event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onCancel()
  }} onPointerDown={event => {
    if (event.button !== 0 || drag.current) return
    drag.current = { id: event.pointerId, start: point(event) }
    event.currentTarget.setPointerCapture(event.pointerId)
  }} onPointerMove={event => {
    if (drag.current?.id !== event.pointerId) return
    const start = drag.current.start, end = point(event)
    setBox({ left: Math.min(start.x, end.x), top: Math.min(start.y, end.y),
      width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) })
  }} onPointerUp={event => {
    if (drag.current?.id !== event.pointerId) return
    const { start } = drag.current
    drag.current = undefined
    const end = point(event)
    setBox(undefined)
    onPick(start, end)
  }} onPointerCancel={() => { drag.current = undefined; setBox(undefined) }}>
    <span>{label} · Esc 取消</span>
    {box && <i style={box} />}
  </div>
}

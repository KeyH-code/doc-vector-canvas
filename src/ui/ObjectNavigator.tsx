import { useState } from 'react'
import { objectKind, objectLabels, type ObjectKind } from '../core/objectNames'
export { objectKind, type ObjectKind } from '../core/objectNames'
import type { CanvasObject } from '../core/scene'
import { Icon } from './Icon'

export const objectKinds = {
  rectangle: { label: objectLabels.rectangle, icon: 'rect' },
  ellipse: { label: objectLabels.ellipse, icon: 'ellipse' },
  square: { label: objectLabels.square, icon: 'square' },
  diamond: { label: objectLabels.diamond, icon: 'diamond' },
  star: { label: objectLabels.star, icon: 'star' },
  line: { label: objectLabels.line, icon: 'line' },
  arrow: { label: objectLabels.arrow, icon: 'arrow' },
  polyline: { label: objectLabels.polyline, icon: 'line' },
  polylineArrow: { label: objectLabels.polylineArrow, icon: 'arrow' },
  curve: { label: objectLabels.curve, icon: 'line' },
  curveArrow: { label: objectLabels.curveArrow, icon: 'arrow' },
  stroke: { label: objectLabels.stroke, icon: 'pen' },
  text: { label: objectLabels.text, icon: 'text' },
  image: { label: objectLabels.image, icon: 'image' },
} as const

export function ObjectNavigator({ objects, selected, editing, onSelect, onLocate, onAgentContext, embedded = false }: {
  objects: readonly CanvasObject[]; selected: ReadonlySet<string>; editing: boolean
  onSelect: (ids: readonly string[], extend: boolean) => void; onLocate: (id: string) => void
  onAgentContext: (x: number, y: number, trigger: HTMLElement) => void
  embedded?: boolean
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<ObjectKind>>(() => new Set())
  const groups = new Map<ObjectKind, CanvasObject[]>()
  for (const object of objects) {
    const kind = objectKind(object), members = groups.get(kind)
    if (members) members.push(object)
    else groups.set(kind, [object])
  }

  function toggle(type: ObjectKind) {
    setCollapsed(previous => {
      const next = new Set(previous)
      if (!next.delete(type)) next.add(type)
      return next
    })
  }

  const content = groups.size === 0 ? <p className="object-empty">暂无对象</p> : (
      <ul className="object-list" aria-label="画布对象">
        {(Object.keys(objectKinds) as ObjectKind[]).map(type => {
          const members = groups.get(type)
          if (!members) return null
          const { label, icon } = objectKinds[type]
          const expanded = !collapsed.has(type), groupId = `object-group-${type}`
          const count = members.filter(object => selected.has(object.id)).length
          const pressed = count === 0 ? false : count === members.length ? true : 'mixed'
          return <li key={type} role="presentation" className="object-group">
            <div className="object-group-head">
              <button type="button" className="group-toggle" aria-label={`${expanded ? '折叠' : '展开'}${label}分组`}
                aria-expanded={expanded} aria-controls={groupId} onClick={() => toggle(type)}><Icon name="chevron" /></button>
              <button type="button" className="group-select" aria-label={`选中全部${label}`} aria-pressed={pressed}
                onClick={event => onSelect(members.map(({ id }) => id), event.shiftKey)}>
                <Icon name={icon} /><span>{label}</span><small>{members.length}</small>
              </button>
            </div>
            <ul className="object-group-items" role="group" aria-label={`${label}条目`} id={groupId} hidden={!expanded}>
              {members.map((object, index) => {
                const name = `${label} ${index + 1}`
                const active = selected.has(object.id)
                const title = object.type === 'text' && object.text.trim() ? object.text.trim().split('\n')[0] : name
                return <li key={object.id} className={active ? 'object-row active' : 'object-row'}>
                  <button type="button" className="object-select" aria-label={`选中${name}`} title={title} aria-pressed={active}
                    onClick={event => onSelect([object.id], event.shiftKey)} onContextMenu={event => {
                      if (!active || editing) return
                      event.preventDefault()
                      onAgentContext(event.clientX, event.clientY, event.currentTarget)
                    }} onKeyDown={event => {
                      if (!active || editing || !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) return
                      event.preventDefault()
                      const box = event.currentTarget.getBoundingClientRect()
                      onAgentContext(box.right, box.top, event.currentTarget)
                    }}>
                    <span>{title}</span>{active && <small>{editing ? '编辑中' : '已选中'}</small>}
                  </button>
                  <button type="button" className="object-locate" aria-label={`定位${name}`} title={`定位${name}`}
                    onClick={() => onLocate(object.id)}><Icon name="locate" /></button>
                </li>
              })}
            </ul>
          </li>
        })}
      </ul>
  )
  return embedded ? content : <section aria-labelledby="content-heading">
    <div className="object-head"><h2 id="content-heading">项目内容</h2><span>{objects.length} 个对象</span></div>
    <div className="canvas-entry"><Icon name="page" />当前画布</div>
    {content}
  </section>
}

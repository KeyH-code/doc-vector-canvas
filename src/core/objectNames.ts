import { isConnector } from './connections'
import type { CanvasObject } from './scene'

export const objectLabels = {
  rectangle: '矩形', ellipse: '椭圆', square: '正方形', diamond: '菱形', star: '五角星',
  line: '直线', arrow: '箭头', polyline: '折线', polylineArrow: '折线箭头',
  curve: '曲线', curveArrow: '曲线箭头', stroke: '笔迹', text: '文字', image: '图片',
} as const

export type ObjectKind = keyof typeof objectLabels

export function objectKind(object: CanvasObject): ObjectKind {
  if (!isConnector(object) || !object.path) return object.type
  return object.type === 'line' ? object.path.kind : object.path.kind === 'polyline' ? 'polylineArrow' : 'curveArrow'
}

export function objectNames(objects: readonly CanvasObject[]) {
  const counts = new Map<ObjectKind, number>()
  return new Map(objects.map(object => {
    const kind = objectKind(object), count = (counts.get(kind) ?? 0) + 1
    counts.set(kind, count)
    return [object.id, objectLabels[kind] + ' ' + count]
  }))
}

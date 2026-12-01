import type { AgentModelRequest, AgentStyle } from './selectionContext'

const colors: Record<string, string> = {
  浅蓝: '#93c5fd', 深蓝: '#1e3a8a', 浅灰: '#d1d5db', 深灰: '#374151',
  红: '#dc2626', 橙: '#ea580c', 黄: '#eab308', 绿: '#16a34a', 青: '#0891b2',
  蓝: '#0000ff', 紫: '#7e22ce', 粉: '#db2777', 灰: '#6b7280', 白: '#ffffff', 黑: '#000000',
  red: '#dc2626', orange: '#ea580c', yellow: '#eab308', green: '#16a34a',
  cyan: '#0891b2', blue: '#0000ff', purple: '#7e22ce', pink: '#db2777',
  gray: '#6b7280', grey: '#6b7280', white: '#ffffff', black: '#000000',
}
const colorPattern = new RegExp('#[0-9a-f]{6}(?![0-9a-z])|' +
  Object.keys(colors).map(name => /^[a-z]/.test(name) ? '\\b' + name + '\\b' : name + '色?').join('|'), 'gi')

function namedColors(part: string) {
  return [...new Set(Array.from(part.matchAll(colorPattern), ([value]) => {
    const name = value.toLowerCase().replace(/色$/, '')
    return colors[name] ?? name
  }))]
}

export function styleFromInstruction(request: AgentModelRequest) {
  const text = request.instruction.normalize('NFKC').toLowerCase()
  // Ambiguous subsets and unsupported operations need the user to specify a new scope.
  if (/(不|别|无需|无须|避免|查询|是否|取消(?:虚线|实线)|保持|保留|删除|移动|缩放|旋转|复制|只改(?:第|左|右|上|下)|第[一二三四五六七八九十0-9]+(?:个|条)|\b(?:only|except|no|not|don.t|remove|what|whether|delete|move|rotate)\b|[?？])/.test(text)) return
  const widthMatches = Array.from(text.matchAll(/(?:线宽|描边宽度|stroke\s*width)\s*(?:调(?:整)?到|设置?为|改[成为]|是|=|:|为|to)?\s*(\d+(?:\.\d+)?)(?![\d.])/g),
    ([, value]) => Number(value))
  if (new Set(widthMatches).size > 1 || widthMatches.some(width => width < 0 || width > 96)) return

  const dashed = /虚线|\bdashed\b/.test(text), solid = /实线|\bsolid\b/.test(text)
  const thicker = /加粗|变粗|\bthicker\b/.test(text), thinner = /变细|减细|\bthinner\b/.test(text)
  if ((dashed && solid) || (thicker && thinner) || (widthMatches.length && (thicker || thinner))) return

  let stroke: string | undefined, fill: string | undefined
  const segments = text.split(/[,，;；\n、]|(?=填充|描边|\bfill\b|\bstroke\b)/)
  for (const part of segments) {
    const isFill = /填充|\bfill\b/.test(part)
    const values = namedColors(part)
    if (isFill && /透明|取消填充|无填充|\btransparent\b/.test(part)) values.push('transparent')
    if (values.length > 1) return
    const color = values[0]
    if (!color) continue
    if (isFill) {
      if (fill && fill !== color) return
      fill = color
    } else {
      if (stroke && stroke !== color) return
      stroke = color
    }
  }

  if (/线宽|描边宽度|stroke\s*width/.test(text) && !widthMatches.length && !thicker && !thinner) return
  if (fill && request.objects.some(({ style }) => style.fill === undefined)) return
  if (stroke === undefined && fill === undefined && !dashed && !solid && !widthMatches.length && !thicker && !thinner) return
  const updates = request.objects.map(({ ref, style }) => {
    const changes: Partial<AgentStyle> = {
      ...(stroke ? { stroke } : {}),
      ...(fill ? { fill } : {}),
      ...(dashed || solid ? { strokeStyle: dashed ? 'dashed' : 'solid' } : {}),
      ...(widthMatches.length ? { strokeWidth: widthMatches[0] } : {}),
      ...(thicker ? { strokeWidth: Math.min(96, Math.max(1, Math.round(style.strokeWidth * 1.5 * 10) / 10)) } : {}),
      ...(thinner ? { strokeWidth: Math.min(style.strokeWidth, Math.round(style.strokeWidth / 1.5 * 10) / 10) } : {}),
    }
    return { ref, changes }
  })
  if (updates.every(({ changes }, index) =>
    Object.entries(changes).every(([key, value]) => request.objects[index].style[key as keyof AgentStyle] === value))) return { updates: [] }
  return { updates }
}

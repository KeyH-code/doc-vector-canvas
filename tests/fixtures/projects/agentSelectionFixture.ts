import type { CanvasScene, LineObject } from '../../../src/core/scene'
import { pdfFixture } from '../documents/pdfFixture'

export function agentSelectionFixture(): CanvasScene {
  const arrow = (id: string, y: number): LineObject => ({ id, type: 'arrow', x: 100, y, dx: 112, dy: 0, rotation: 0,
    stroke: '#243f70', strokeWidth: 5 })
  return { id: 'agent-selection-fixture', objects: [], document: { source: { kind: 'pdf', data: pdfFixture().toString('base64') }, pages: [
    { id: 'first', width: 200, height: 300, text: 'FIRST BASE TEXT', scene: { id: 'first', objects: [arrow('a', 115), arrow('b', 155), arrow('c', 210)] } },
    { id: 'second', width: 200, height: 320, text: 'SECOND BASE TEXT', scene: { id: 'second', objects: [arrow('a', 130)] } },
  ] } }
}

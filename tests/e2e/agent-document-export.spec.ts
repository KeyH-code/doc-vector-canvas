import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { safeUnzipSync } from '@web-ppt/core/zip'
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { decodeProject, encodeProject } from '../../src/project/projectFile'
import { agentSelectionFixture } from '../fixtures/projects/agentSelectionFixture'
import type { CanvasScene } from '../../src/core/scene'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const original = [36, 63, 112] as const
const blue = [0, 0, 255] as const
type Image = { width: number; height: number; pixels: Uint8Array; channels: 3 | 4 }
type Format = 'PDF' | 'PPTX'

async function open(page: Page, name: string, mimeType: string, buffer: Buffer) {
  const pending = page.waitForEvent('filechooser')
  await button(page, '打开项目').click()
  await (await pending).setFiles({ name, mimeType, buffer })
  await expect(button(page, '第 1 页').locator('img')).toBeVisible()
}

async function download(page: Page, label: string) {
  const pending = page.waitForEvent('download')
  await button(page, label).click()
  return pending
}

async function snapshot(page: Page) {
  const file = await download(page, '保存项目')
  return readFile((await file.path())!)
}

async function sample(page: Page, format: Format): Promise<CanvasScene> {
  if (format === 'PDF') return agentSelectionFixture()
  const file = await readFile(new URL('../fixtures/documents/standard.pptx', import.meta.url))
  await open(page, 'standard.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', file)
  const decoded = decodeProject((await snapshot(page)).toString('utf8'))
  if (!decoded.ok || decoded.scene.document?.source.kind !== 'pptx') throw new Error('Expected real PPTX import')
  const project = decoded.scene, doc = project.document!
  const [first, second, ...rest] = doc.pages
  const arrow = (id: string, y: number) => ({ type: 'arrow', id, x: 220, y, dx: 160, dy: 0, rotation: 0, stroke: '#243f70', strokeWidth: 5 } as const)
  return { ...project, document: { ...doc, pages: [
    { ...first, scene: { ...first.scene, objects: [arrow('a', 285),
      { type: 'rectangle', id: 'b', x: 220, y: 370, width: 140, height: 42, rotation: 0, stroke: '#243f70', strokeWidth: 5, fill: '#edf1f5' },
      arrow('c', 455),
    ] } },
    { ...second, scene: { ...second.scene, objects: [arrow('a', 320)] } }, ...rest,
  ] } }
}

async function preview(page: Page, second: string) {
  await button(page, '选中箭头 1').click()
  await button(page, second).click({ modifiers: ['Shift'] })
  await button(page, second).press('Shift+F10')
  const quick = page.getByRole('dialog', { name: '和 Agent 聊聊这个选区' })
  await quick.getByRole('textbox', { name: '本次画布交互内容' }).fill('改成蓝色虚线')
  await quick.getByRole('button', { name: '确认', exact: true }).click()
  await button(page, '发送').click()
  await expect(page.getByText('Agent 预览 · 尚未应用')).toBeVisible()
  await expect.poll(() => page.getByTestId('canvas-stage').locator('canvas.lower-canvas').evaluate(node => {
    const canvas = node as HTMLCanvasElement, data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 0; i < data.length; i += 4) if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 255 && data[i + 3] === 255) return true
    return false
  })).toBe(true)
}

async function exportCurrent(page: Page, format: Format) {
  await button(page, `导出 ${format}`).click()
  const dialog = page.getByRole('dialog', { name: `导出 ${format}` })
  await dialog.getByRole('button', { name: '当前页', exact: true }).click()
  const file = await download(page, `下载 ${format}`)
  expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`))
  const bytes = await readFile((await file.path())!)
  await expect(dialog).toBeHidden()
  return bytes
}

// Count uninterrupted runs of exact stroke color. Sample inside the shaft, away from the arrow tip.
function shaft(image: Image, y: number, rgb: readonly number[], leftRatio: number, rightRatio: number) {
  const left = Math.round(image.width * leftRatio), right = Math.round(image.width * rightRatio)
  let runs = 0, count = 0, previous = false
  for (let x = left; x < right; x++) {
    const i = (y * image.width + x) * image.channels
    const matches = rgb.every((color, c) => image.pixels[i + c] === color) && (image.channels === 3 || image.pixels[i + 3] === 255)
    if (matches) { count++; if (!previous) runs++ }
    previous = matches
  }
  return { count, runs }
}

async function pdfSignature(bytes: Buffer, kept: boolean) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(pdf.getPageCount()).toBe(1)
  const [page] = pdf.getPages()
  expect(page.getSize()).toEqual({ width: 200, height: 300 })
  const contents = page.node.Contents()
  const contentStreams = contents instanceof PDFArray ? contents.asArray().map(ref => pdf.context.lookup(ref)) : [contents]
  const text = contentStreams.flatMap(stream => stream instanceof PDFRawStream
    ? [Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')] : []).join('\n')
  expect(text).toContain('FIRST BASE TEXT')
  expect(text).not.toContain('SECOND BASE TEXT')
  const resources = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
  expect(resources?.keys()).toHaveLength(1)
  const stream = resources!.lookup(resources!.keys()[0])
  if (!(stream instanceof PDFRawStream)) throw new Error('Expected a PDF image stream for the editable layer')
  expect(stream.dict.get(PDFName.of('Subtype'))).toBe(PDFName.of('Image'))
  expect(stream.dict.get(PDFName.of('ColorSpace'))).toBe(PDFName.of('DeviceRGB'))
  const width = stream.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()
  const height = stream.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber()
  const pixels = decodePDFRawStream(stream).decode()
  expect(pixels.length).toBe(width * height * 3)
  const image: Image = { width, height, pixels, channels: 3 }
  for (const [index, y] of [115, 155, 210].entries()) {
    const dashed = kept && index < 2
    const row = Math.floor(y / 300 * height)
    const stroke = shaft(image, row, dashed ? blue : original, .25, .55)
    expect(stroke.count).toBeGreaterThan(20)
    if (dashed) expect(stroke.runs).toBeGreaterThan(1)
    else expect(stroke.runs).toBe(1)
    expect(shaft(image, row, dashed ? original : blue, .25, .55).count).toBe(0)
  }
  return Buffer.from(pixels)
}

async function pptxSignature(page: Page, bytes: Buffer, kept: boolean) {
  const parts = safeUnzipSync(bytes)
  const xml = (path: string) => Buffer.from(parts[path]).toString('utf8')
  expect(Object.keys(parts).filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path))).toEqual(['ppt/slides/slide1.xml'])
  expect(xml('ppt/presentation.xml')).toContain('cx="9144000" cy="6858000"')
  const slide = xml('ppt/slides/slide1.xml')
  const relations = xml('ppt/slides/_rels/slide1.xml.rels')
  // Follow slide relationship IDs rather than expecting a ZIP media filename or order.
  const view = await page.evaluate(({ slide, relations }) => {
    const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
    const doc = parse(slide), rel = parse(relations)
    const refs = new Map([...rel.documentElement.children].map(node => [node.getAttribute('Id'), node.getAttribute('Target')]))
    const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    const path = (node: Element) => {
      const ref = node.getElementsByTagNameNS('*', 'blip')[0]?.getAttributeNS(ns, 'embed')
      return new URL(refs.get(ref ?? null)!, 'https://package.invalid/ppt/slides/slide1.xml').pathname.slice(1)
    }
    const shapes = [...doc.getElementsByTagNameNS('*', 'sp')].map(node => {
      const line = node.getElementsByTagNameNS('*', 'ln')[0]
      return { color: line.getElementsByTagNameNS('*', 'srgbClr')[0]?.getAttribute('val'),
        dash: line.getElementsByTagNameNS('*', 'prstDash')[0]?.getAttribute('val'),
        shape: node.getElementsByTagNameNS('*', 'prstGeom')[0]?.getAttribute('prst') }
    })
    return { background: path(doc.getElementsByTagNameNS('*', 'bg')[0]),
      pictures: [...doc.getElementsByTagNameNS('*', 'pic')].sort((a, b) => Number(a.getElementsByTagNameNS('*', 'off')[0].getAttribute('y')) -
        Number(b.getElementsByTagNameNS('*', 'off')[0].getAttribute('y'))).map(path), shapes }
  }, { slide, relations })
  expect(view.shapes).toEqual([{ color: kept ? '0000FF' : '243F70', dash: kept ? 'dash' : 'solid', shape: 'rect' }])
  expect(view.pictures).toHaveLength(2)
  const pictures = view.pictures.map(path => Buffer.from(parts[path]).toString('base64'))
  for (const [index, png] of pictures.entries()) {
    const decoded = await page.evaluate(async base64 => {
      const source = new window.Image()
      source.src = `data:image/png;base64,${base64}`
      await source.decode()
      const canvas = document.createElement('canvas')
      canvas.width = source.naturalWidth; canvas.height = source.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(source, 0, 0)
      return { width: canvas.width, height: canvas.height, pixels: Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data) }
    }, png)
    const image: Image = { ...decoded, channels: 4, pixels: Uint8Array.from(decoded.pixels) }
    const dashed = kept && index === 0, y = Math.floor(image.height / 2)
    const stroke = shaft(image, y, dashed ? blue : original, .06, .62)
    expect(stroke.count).toBeGreaterThan(20)
    if (dashed) expect(stroke.runs).toBeGreaterThan(1)
    else expect(stroke.runs).toBe(1)
    expect(shaft(image, y, dashed ? original : blue, .06, .62).count).toBe(0)
  }
  return { background: Buffer.from(parts[view.background]).toString('base64'), pictures, shapes: view.shapes }
}

for (const format of ['PDF', 'PPTX'] as const) {
  test(`Agent 待保留样式不进实际 ${format}；保留后导出新样式，撤销恢复`, async ({ page, context, baseURL }, testInfo) => {
    test.setTimeout(60_000)
    const outbound: string[] = []
    page.on('request', request => {
      const url = request.url()
      if (/^https?:/.test(url) && (!url.startsWith(`${baseURL}/`) || new URL(url).pathname.startsWith('/api/agent/'))) outbound.push(url)
    })
    await page.goto('/')
    await expect(button(page, '打开项目')).toBeVisible()
    await context.setOffline(true)
    const project = await sample(page, format)
    await open(page, `${format} Agent 导出小样.json`, 'application/json', Buffer.from(encodeProject(project)))
    const baseline = await snapshot(page)
    await writeFile(testInfo.outputPath('original.canvas.json'), baseline)
    const signature = (bytes: Buffer, kept: boolean) => format === 'PDF' ? pdfSignature(bytes, kept) : pptxSignature(page, bytes, kept)
    const exportStage = async (name: string, kept = false) => {
      const bytes = await exportCurrent(page, format)
      await writeFile(testInfo.outputPath(`${name}.${format.toLowerCase()}`), bytes)
      return signature(bytes, kept)
    }

    const initial = await exportStage('before')
    await preview(page, format === 'PDF' ? '选中箭头 2' : '选中矩形 1')
    expect(await exportStage('pending')).toEqual(initial)
    expect(await snapshot(page)).toEqual(baseline)
    await expect(button(page, '保留')).toBeVisible()
    await expect(button(page, '撤销')).toBeDisabled()
    await button(page, '保留').click()
    await expect(button(page, '撤销')).toBeEnabled()
    await writeFile(testInfo.outputPath('kept.canvas.json'), await snapshot(page))
    const changed = await exportStage('kept', true)
    expect(changed).not.toEqual(initial)
    if ('background' in initial && 'background' in changed) {
      expect(changed.background).toBe(initial.background)
      expect(changed.pictures[1]).toBe(initial.pictures[1])
    }
    await button(page, '第 2 页').click()
    await button(page, '撤销').click()
    await expect(button(page, '第 1 页')).toHaveAttribute('aria-current', 'page')
    expect(await exportStage('undone')).toEqual(initial)
    expect(await snapshot(page)).toEqual(baseline)
    await expect(button(page, '撤销')).toBeDisabled()
    await expect(button(page, '重做')).toBeEnabled()
    expect(outbound).toEqual([])
  })
}

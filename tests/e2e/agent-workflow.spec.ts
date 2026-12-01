import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { decodeProject } from '../../src/project/projectFile'
import { pdfFixture } from '../fixtures/documents/pdfFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: '画布 Agent' })

async function open(page: Page, name: string, mimeType: string, buffer: Buffer) {
  const pending = page.waitForEvent('filechooser')
  await button(page, '打开项目').click()
  await (await pending).setFiles({ name, mimeType, buffer })
  await expect(button(page, '第 1 页')).toBeVisible()
}

async function drawRegion(page: Page, label: string, pageWidth: number, pageHeight: number,
  left: number, top: number, right: number, bottom: number) {
  await button(page, label).click()
  const layer = page.getByRole('group', { name: label, exact: true })
  const box = (await layer.boundingBox())!
  const zoom = Number(await page.getByRole('combobox', { name: '画布缩放' }).inputValue())
  const x = box.x + (box.width - pageWidth * zoom) / 2, y = box.y + (box.height - pageHeight * zoom) / 2
  await page.mouse.move(x + left * zoom, y + top * zoom)
  await page.mouse.down()
  await page.mouse.move(x + right * zoom, y + bottom * zoom, { steps: 5 })
  await page.mouse.up()
}

test('PDF 圈选读取实际选区，原文引用可跨页回看', async ({ page, context }) => {
  await page.goto('/')
  await open(page, 'source.pdf', 'application/pdf', pdfFixture())
  await context.setOffline(true)
  await button(page, 'Agent').click()
  await drawRegion(page, '框选 PDF 原文', 200, 300, 20, 115, 180, 140)
  await expect(panel(page).getByText(/框内没有可定位/)).toBeVisible()
  await drawRegion(page, '框选 PDF 原文', 200, 300, 20, 75, 190, 115)
  await expect(button(page, '第 1 页 · FIRST BASE TEXT')).toBeVisible()
  await button(page, '发送').click()
  await expect(panel(page).getByTestId('agent-reply').last()).toContainText('FIRST BASE TEXT')
  await button(page, '第 2 页').click()
  await drawRegion(page, '框选 PDF 原文', 200, 320, 50, 40, 110, 235)
  await expect(button(page, '第 2 页 · SECOND BASE TEXT')).toBeVisible()
  await button(page, '原文 · 第 1 页 · 选区').click()
  await expect(button(page, '第 1 页')).toHaveAttribute('aria-current', 'page')
})

test('PPTX 提供离线本页正文，引用明确为页级', async ({ page, context }) => {
  await page.goto('/')
  const pptx = await readFile(new URL('../fixtures/documents/standard.pptx', import.meta.url))
  await open(page, 'source.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pptx)
  await context.setOffline(true)
  await button(page, 'Agent').click()
  await button(page, '引用本页文字').click()
  await expect(button(page, '移除原文')).toBeVisible()
  await button(page, '发送').click()
  await expect(button(page, '原文 · 第 1 页 · 本页文字')).toBeVisible()
  await expect(panel(page).getByTestId('agent-reply').last()).toContainText('所选原文摘录')
  await expect(button(page, '保留')).toBeHidden()
})

async function save(page: Page) {
  const pending = page.waitForEvent('download')
  await button(page, '保存项目').click()
  return readFile((await (await pending).path())!, 'utf8')
}

test('离线全流程：引用原文、生成图元、局部改图、撤销、保存重开和 PDF 导出', async ({ page, context }) => {
  await page.goto('/')
  await open(page, 'steps.pdf', 'application/pdf', pdfFixture('In -> Process -> Out'))
  await context.setOffline(true)
  const original = await save(page)
  await button(page, 'Agent').click()
  await drawRegion(page, '框选 PDF 原文', 200, 300, 20, 75, 195, 115)
  await expect(button(page, '第 1 页 · In -> Process -> Out')).toBeVisible()
  await drawRegion(page, '框选流程图放置区域', 200, 300, 5, 120, 195, 291)
  await button(page, '生成流程图').click()
  await expect(panel(page).getByText('新增 8 个可编辑图元')).toBeVisible()
  await expect(button(page, '选中箭头 1')).toHaveCount(0)
  expect(await save(page)).toBe(original)
  await button(page, '保留').click()
  await expect(button(page, '选中箭头 1')).toBeVisible()
  const generatedJson = await save(page)
  const generated = decodeProject(generatedJson)
  if (!generated.ok) throw new Error(generated.code)
  const objects = generated.scene.document!.pages[0].scene.objects
  expect(objects.flatMap(object => object.type === 'text' ? [object.text] : [])).toEqual(['In', 'Process', 'Out'])
  expect(objects.filter(object => object.type === 'arrow')).toHaveLength(2)
  for (const object of objects) if (object.type === 'arrow') {
    expect(object.startBinding?.targetId).toBeTruthy()
    expect(object.endBinding?.targetId).toBeTruthy()
  }

  await button(page, '选中箭头 1').click()
  await button(page, '修改选中图元').click()
  await panel(page).getByRole('textbox').fill('改成橙色虚线，线宽 4')
  await button(page, '发送').click()
  await expect(panel(page).getByText(/#ea580c.*虚线.*线宽 4/)).toBeVisible()
  expect(await save(page)).toBe(generatedJson)
  await button(page, '保留').click()
  const editedJson = await save(page)
  const edited = decodeProject(editedJson)
  if (!edited.ok) throw new Error(edited.code)
  const arrows = edited.scene.document!.pages[0].scene.objects.filter(object => object.type === 'arrow')
  expect(arrows[0]).toMatchObject({ stroke: '#ea580c', strokeStyle: 'dashed', strokeWidth: 4 })
  expect(arrows[1]).toMatchObject({ stroke: '#5371a6', strokeWidth: 2 })
  await button(page, '撤销').click()
  expect(await save(page)).toBe(generatedJson)
  await button(page, '撤销').click()
  expect(await save(page)).toBe(original)

  await open(page, 'edited.canvas.json', 'application/json', Buffer.from(editedJson))
  await expect(button(page, 'Agent')).toBeVisible()
  await expect(button(page, '选中箭头 1')).toBeVisible()
  expect(await save(page)).toBe(editedJson)
  await button(page, '导出 PDF').click()
  const dialog = page.getByRole('dialog', { name: '导出 PDF' })
  await dialog.getByRole('button', { name: '当前页', exact: true }).click()
  const pending = page.waitForEvent('download')
  await button(page, '下载 PDF').click()
  const pdf = await PDFDocument.load(await readFile((await (await pending).path())!))
  expect(pdf.getPages().map(page => page.getSize())).toEqual([{ width: 200, height: 300 }])
  const overlay = pdf.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
  expect(overlay?.keys().length).toBeGreaterThan(0)
})

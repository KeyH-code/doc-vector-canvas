import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { safeUnzipSync } from '@web-ppt/core/zip'
import { PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } from 'pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { agentApiPath } from '../../src/agent/apiConfig'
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

test('PDF 按 UserUnit 选取完整文字项，字体切换不改变原文词形', async ({ page }) => {
  const fixture = await PDFDocument.create()
  const docPage = fixture.addPage([200, 300])
  docPage.node.set(PDFName.of('UserUnit'), PDFNumber.of(2))
  const regular = await fixture.embedFont(StandardFonts.Helvetica)
  const bold = await fixture.embedFont(StandardFonts.HelveticaBold)
  const size = 18, end = 40 + regular.widthOfTextAtSize('Mini', size)
  docPage.drawText('Mini', { x: 40, y: 200, font: regular, size })
  docPage.drawText('Max', { x: end, y: 200, font: bold, size })
  await page.goto('/')
  await open(page, 'user-unit.pdf', 'application/pdf', Buffer.from(await fixture.save()))
  await button(page, 'Agent').click()
  await button(page, '回到内容').click()
  await drawRegion(page, '框选 PDF 原文', 400, 600, 70, 160, end * 2 - 10, 230)
  await expect(panel(page).getByText(/框内没有可定位/)).toBeVisible()
  await drawRegion(page, '框选 PDF 原文', 400, 600, 70, 160, 260, 230)
  await expect(button(page, '第 1 页 · MiniMax')).toBeVisible()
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
  await button(page, '回到内容').click()
  await drawRegion(page, '框选流程图放置区域', 720, 540, 105, 205, 670, 505)
  await panel(page).getByRole('textbox').fill('Collect -> Check -> Submit')
  await button(page, '生成流程图').click()
  await button(page, '保留').click()
  await button(page, '导出 PPTX').click()
  const dialog = page.getByRole('dialog', { name: '导出 PPTX' })
  await dialog.getByRole('button', { name: '当前页', exact: true }).click()
  const download = page.waitForEvent('download')
  await button(page, '下载 PPTX').click()
  const parts = safeUnzipSync(await readFile((await (await download).path())!))
  const slide = Buffer.from(parts['ppt/slides/slide1.xml']).toString('utf8')
  for (const label of ['Collect', 'Check', 'Submit']) expect(slide).toContain('>' + label + '</a:t>')
  expect(slide.match(/<a:prstGeom prst="rect"/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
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
  await panel(page).getByRole('textbox').fill('进行流程图编写')
  await panel(page).getByRole('textbox').press('Enter')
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
  await expect(panel(page).getByText('已选 1 个图元，发送时一并带入')).toBeVisible()
  await panel(page).getByRole('textbox').fill('这条箭头从哪里指向哪里？')
  await panel(page).getByRole('textbox').press('Enter')
  await expect(panel(page).getByText(/箭头 1：矩形 1 → 矩形 2/)).toBeVisible()
  await expect(button(page, '保留')).toBeHidden()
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


test('页面配置 API，回车与发送按钮直接使用配置的模型和本轮原文', async ({ page, baseURL }) => {
  const outgoing: { path?: string; authorization?: string; body: Record<string, unknown> }[] = []
  const upstream = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    outgoing.push({ path: request.url, authorization: request.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8')) })
    const event = (delta: object, finish_reason: string | null = null) =>
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n'
    const proposal = JSON.stringify({ kind: 'flow', nodes: ['源程序字符流', '词法分析器', '词素序列', '词法单元输出', '符号表'],
      edges: [[0, 1], [1, 2], [2, 3]] })
    const content = outgoing.length === 1 ? '根据原文，流程如下。\n\n提案结构：\n' + proposal + '\n\n说明：保留符号表为独立节点。' : '已收到问题。'
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.end(event({ content }) +
      event({}, 'stop') + 'data: [DONE]\n\n')
  })
  await new Promise<void>((resolve, reject) => {
    upstream.once('error', reject)
    upstream.listen(0, '127.0.0.1', resolve)
  })
  const apiUrl = 'http://127.0.0.1:' + (upstream.address() as AddressInfo).port + '/v1'
  try {
    const denied = await page.request.post(agentApiPath, { headers: { Origin: 'https://other.example' }, data: {} })
    expect(denied.status()).toBe(403)
    const invalid = await page.request.post(agentApiPath, { headers: { Origin: baseURL! }, data: {
      baseUrl: 'http://example.com', model: 'provider-model',
      context: { instruction: '整理流程', interactions: [], objects: [] },
    } })
    expect(invalid.status()).toBe(400)

    await page.goto('/')
    await open(page, 'source.pdf', 'application/pdf', pdfFixture())
    await button(page, 'Agent').click()
    await button(page, 'API 配置').click()
    const config = page.getByRole('dialog', { name: 'API 配置' })
    await config.getByLabel('Base URL').fill(apiUrl)
    const key = config.getByLabel('API Key')
    await expect(key).toHaveAttribute('type', 'password')
    await key.fill('test-token')
    await config.getByLabel('Model', { exact: true }).fill('provider-model')
    await config.getByRole('button', { name: '保存并启用在线模式' }).click()
    await expect(button(page, 'API 配置')).toHaveAttribute('data-online', 'true')
    await drawRegion(page, '框选 PDF 原文', 200, 300, 20, 75, 195, 115)
    await expect(button(page, '第 1 页 · FIRST BASE TEXT')).toBeVisible()
    const input = panel(page).getByRole('textbox')
    await input.fill('进行流程图编写')
    expect(outgoing).toEqual([])
    await input.press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const expectedContext = { instruction: '进行流程图编写', interactions: [], objects: [], sourceText: 'FIRST BASE TEXT', mode: 'diagram' }
    await expect(panel(page).getByText('新增 13 个可编辑图元')).toBeVisible()
    await expect(panel(page).getByTestId('agent-reply').last()).not.toContainText('提案结构')
    expect(outgoing).toHaveLength(1)
    expect(outgoing[0]).toMatchObject({ path: '/v1/chat/completions', authorization: 'Bearer test-token', body: {
      model: 'provider-model', stream: true,
      messages: [{ role: 'system', content: expect.any(String) }, { role: 'user', content: expect.any(String) }],
    } })
    const messages = outgoing[0].body.messages as { role: string; content: string }[]
    expect(JSON.parse(messages[1].content)).toEqual(expectedContext)
    expect(JSON.stringify(outgoing[0].body)).not.toContain('test-token')
    await expect(button(page, '选中箭头 1')).toHaveCount(0)
    await button(page, '保留').click()
    await button(page, '选中箭头 1').click()
    await expect(panel(page).getByText('已选 1 个图元，发送时一并带入')).toBeVisible()
    expect(outgoing).toHaveLength(1)
    await input.fill('把这个箭头改成橙色')
    await button(page, '发送').click()
    await expect(panel(page).getByText('已收到问题。')).toBeVisible()
    expect(outgoing).toHaveLength(2)
    const selection = (outgoing[1].body.messages as { role: string; content: string }[])[1]
    const payload = JSON.parse(selection.content)
    expect(payload).toMatchObject({
      instruction: '把这个箭头改成橙色', interactions: [], mode: 'style',
      objects: [{ ref: 'o1', type: 'arrow', style: { stroke: '#5371a6', strokeWidth: 2, strokeStyle: 'solid' } }],
      connections: {
        objects: [{ ref: 'o1', label: '箭头 1' }, { ref: 'r1', label: '矩形 1' }, { ref: 'r2', label: '矩形 2' }],
        links: [{ ref: 'o1', start: { binding: { ref: 'r1', kind: 'edge' } }, end: { binding: { ref: 'r2', kind: 'edge' } } }],
        truncated: false,
      },
    })
    expect(payload.sourceText).toBeUndefined()

    await button(page, 'API 配置').click()
    await config.getByRole('button', { name: '切回本地' }).click()
    await expect(button(page, 'API 配置')).toHaveAttribute('data-online', 'false')
    await page.reload()
    await button(page, 'Agent').click()
    await expect(button(page, 'API 配置')).toHaveAttribute('data-online', 'true')
    await input.fill('继续在线提问')
    await input.press('Enter')
    await expect(panel(page).getByText('已收到问题。')).toBeVisible()
    expect(outgoing).toHaveLength(3)
    expect(outgoing[2]).toMatchObject({ authorization: 'Bearer test-token', body: { model: 'provider-model' } })
    await button(page, 'API 配置').click()
    await config.getByRole('button', { name: '清除配置' }).click()
    await page.reload()
    await button(page, 'Agent').click()
    await expect(button(page, 'API 配置')).toHaveAttribute('data-online', 'false')
    await button(page, 'API 配置').click()
    await expect(config.getByLabel('API Key')).toHaveValue('')
  } finally {
    await new Promise<void>(resolve => upstream.close(() => resolve()))
  }
})

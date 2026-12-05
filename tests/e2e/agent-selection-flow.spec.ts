import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { decodeProject, encodeProject } from '../../src/project/projectFile'
import { agentSelectionFixture } from '../fixtures/projects/agentSelectionFixture'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const agent = (page: Page) => page.getByRole('region', { name: '画布 Agent' })
const stage = (page: Page) => page.getByTestId('canvas-stage')
const dialog = (page: Page) => page.getByRole('dialog', { name: '和 Agent 聊聊这个选区' })

async function openSample(page: Page) {
  await page.goto('/')
  const file = page.waitForEvent('filechooser')
  await button(page, '打开项目').click()
  await (await file).setFiles({ name: 'Agent 原创小样.json', mimeType: 'application/json', buffer: Buffer.from(encodeProject(agentSelectionFixture())) })
  await expect(button(page, '选中箭头 1')).toBeVisible()
}

async function fillQuick(page: Page, text: string) {
  const quick = dialog(page)
  await quick.getByRole('textbox', { name: '本次画布交互内容' }).fill(text)
  await quick.getByRole('button', { name: '确认', exact: true }).click()
}

async function firstPair(page: Page) {
  await button(page, '选中箭头 1').click()
  await button(page, '选中箭头 2').click({ modifiers: ['Shift'] })
  await button(page, '选中箭头 2').press('Shift+F10')
  await fillQuick(page, '改成蓝色虚线')
}

async function download(page: Page, label = '保存项目') {
  const pending = page.waitForEvent('download')
  await button(page, label).click()
  return readFile((await (await pending).path())!, 'utf8')
}

async function pixels(page: Page) {
  return stage(page).locator('canvas.lower-canvas').evaluate(canvas => {
    const target = canvas as HTMLCanvasElement, data = target.getContext('2d')!.getImageData(0, 0, target.width, target.height).data
    let blue = 0, original = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 255 && data[i + 3] === 255) blue++
      if (data[i] === 36 && data[i + 1] === 63 && data[i + 2] === 112 && data[i + 3] === 255) original++
    }
    return { blue, original }
  })
}

test('右键就地输入打开小框，取消不唤起主对话或生成标记', async ({ page }) => {
  await openSample(page)
  await expect(agent(page)).toBeHidden()
  await button(page, '选中箭头 1').click()
  const canvas = stage(page).locator('canvas.upper-canvas')
  const box = (await canvas.boundingBox())!, zoom = Number(await page.getByRole('combobox', { name: '画布缩放' }).inputValue())
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 - 35 * zoom }
  await page.mouse.click(point.x, point.y + 40 * zoom, { button: 'right' })
  await expect(dialog(page)).toBeHidden()
  await page.mouse.click(point.x, point.y, { button: 'right' })
  await expect(dialog(page)).toBeVisible()
  await expect(agent(page)).toBeHidden()
  await expect(dialog(page).getByRole('button', { name: '确认', exact: true })).toBeDisabled()
  await dialog(page).getByRole('textbox').press('Escape')
  await expect(dialog(page)).toBeHidden()
  await button(page, 'Agent').click()
  await expect(button(page, 'API 配置')).toBeVisible()
  await expect(button(page, 'API 配置')).toHaveAttribute('data-online', 'false')
  await expect(agent(page).getByRole('button', { name: '发送', exact: true })).toBeDisabled()
  const input = agent(page).getByRole('textbox')
  await input.fill('这个流程怎么读？')
  await input.press('Shift+Enter')
  await expect(input).toHaveValue('这个流程怎么读？\n')
  await expect(agent(page).getByTestId('agent-reply')).toHaveCount(0)
  await input.press('Enter')
  await expect(agent(page).getByText(/当前选区没有记录到显式端点绑定/)).toBeVisible()
  await expect(button(page, '保留')).toBeHidden()
})

test('多标记只改获准图元；流式回复、原位预览、离线和一次跨页撤销', async ({ page, context }) => {
  await page.clock.install()
  await openSample(page)
  await context.setOffline(true)
  const original = await download(page)
  await firstPair(page)
  await expect(agent(page)).toBeVisible()
  await expect(agent(page).getByRole('button', { name: /^交互 1 ·/ })).toBeVisible()
  await button(page, '选中箭头 3').click()
  await button(page, '选中箭头 3').press('Shift+F10')
  await fillQuick(page, '第三条表示什么？')
  await expect(agent(page).getByRole('button', { name: /^交互 [12] ·/ })).toHaveCount(2)
  const send = agent(page).getByRole('button', { name: '发送', exact: true })
  await expect(send).toBeEnabled()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)))
  await send.dispatchEvent('click')
  const reply = agent(page).getByTestId('agent-reply')
  await expect(reply).toHaveText('我会先预览蓝色虚线，')
  await expect(button(page, '保留')).toBeHidden()
  await expect.poll(() => pixels(page)).toMatchObject({ blue: 0 })
  await page.clock.runFor(350)
  await expect(reply).toHaveText(/你确认保留后才会应用/)
  await expect(reply).toHaveCount(1)
  await expect(button(page, '保留')).toBeVisible()
  await page.clock.resume()
  await expect.poll(async () => (await pixels(page)).blue).toBeGreaterThan(30)
  await expect.poll(async () => (await pixels(page)).original).toBeGreaterThan(30)
  expect(await download(page)).toBe(original)
  expect(await download(page, '导出选中 SVG')).not.toContain('#0000ff')
  await expect(button(page, '撤销')).toBeDisabled()
  await button(page, '保留').click()
  await expect(agent(page).getByRole('status').filter({ hasText: /^已应用到画布$/ })).toBeVisible()
  await expect(agent(page).getByText('应用前的建议', { exact: true })).toBeVisible()
  await expect(agent(page).getByText('画布预览 · 尚未应用', { exact: true })).toBeHidden()
  const result = decodeProject(await download(page))
  expect(result).toMatchObject({ ok: true })
  if (!result.ok) throw new Error(result.code)
  expect(result.scene.document!.pages[0].scene.objects.map(object => 'stroke' in object ? [object.stroke, object.strokeStyle] : [])).toEqual([
    ['#0000ff', 'dashed'], ['#0000ff', 'dashed'], ['#243f70', undefined],
  ])
  expect(result.scene.document!.pages[1]).toEqual(agentSelectionFixture().document!.pages[1])
  await button(page, '第 2 页').click()
  await button(page, '撤销').click()
  await expect(button(page, '第 1 页')).toHaveAttribute('aria-current', 'page')
  expect(await download(page)).toBe(original)
  await expect(button(page, '撤销')).toBeDisabled()
})

test('标记可跨页回看而不变更历史；改选销毁旧建议，不保留清掉像素', async ({ page }) => {
  await openSample(page)
  await firstPair(page)
  const panel = agent(page)
  await panel.getByRole('button', { name: '发送', exact: true }).click()
  await expect(button(page, '不保留')).toBeVisible()
  expect(await download(page, '导出选中 SVG')).not.toContain('#0000ff')
  await button(page, '不保留').click()
  await expect(panel.getByRole('status').filter({ hasText: /^未应用，画布未改动$/ })).toBeVisible()
  await expect.poll(async () => (await pixels(page)).blue).toBe(0)
  await firstPair(page)
  await panel.getByRole('button', { name: '发送', exact: true }).click()
  await expect(button(page, '保留')).toBeVisible()
  await button(page, '选中箭头 3').click()
  await expect(button(page, '保留')).toBeHidden()
  await expect(panel.getByText('本次回复或建议已失效。')).toBeVisible()
  await button(page, '第 2 页').click()
  await panel.getByRole('button', { name: /^交互 1 ·/ }).click()
  await expect(button(page, '第 1 页')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('已定位交互 · 仅高亮')).toBeVisible()
  await expect(button(page, '选中箭头 1')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, '撤销')).toBeDisabled()
})

test('定位标记不会借属性失焦提交未确认的手工编辑', async ({ page }) => {
  await openSample(page)
  await firstPair(page)
  const panel = agent(page)
  await panel.getByRole('button', { name: '发送', exact: true }).click()
  await expect(button(page, '不保留')).toBeVisible()
  await button(page, '不保留').click()
  await button(page, '选中箭头 3').click()
  const field = page.getByRole('spinbutton', { name: '线宽' })
  await field.fill('8')
  await panel.getByRole('button', { name: /^交互 1 ·/ }).click()
  await expect(field).toBeFocused()
  await expect(panel.getByText('请先结束正在进行的画布操作。')).toBeVisible()
  await expect(button(page, '撤销')).toBeDisabled()
  await field.press('Enter')
  await expect(button(page, '撤销')).toBeEnabled()
})

test('在窄窗暗色模式仍能操作；IME 组合态时不确认、不发送', async ({ page }, testInfo) => {
  await openSample(page)
  await button(page, '暗色').click()
  await button(page, '选中箭头 1').click()
  await button(page, '选中箭头 1').press('Shift+F10')
  const quickInput = dialog(page).getByRole('textbox')
  await quickInput.fill('改成蓝色虚线')
  await quickInput.dispatchEvent('compositionstart')
  await dialog(page).getByRole('button', { name: '确认', exact: true }).click()
  await expect(dialog(page)).toBeVisible()
  await expect(agent(page)).toBeHidden()
  await quickInput.dispatchEvent('compositionend')
  await dialog(page).getByRole('button', { name: '确认', exact: true }).click()
  const panel = agent(page)
  await expect(panel.getByRole('button', { name: /^交互 1 ·/ })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 760 })
  await expect.poll(async () => {
    const canvas = await stage(page).boundingBox(), dock = await panel.boundingBox()
    return !!canvas && !!dock && canvas.y + canvas.height <= dock.y && dock.x + dock.width <= 390
  }).toBe(true)
  const input = panel.getByRole('textbox'), send = panel.getByRole('button', { name: '发送', exact: true })
  await input.dispatchEvent('compositionstart')
  await input.press('Enter')
  await send.click()
  await expect(panel.getByTestId('agent-reply')).toHaveCount(0)
  await input.dispatchEvent('compositionend')
  await input.press('Enter')
  await expect(panel.getByRole('button', { name: '保留', exact: true })).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('narrow-dark.png') })
})

test('对话目录跨轮次复用图元，读取当前样式且不创建编辑建议', async ({ page, context }) => {
  await openSample(page)
  await context.setOffline(true)
  for (const number of [1, 3]) {
    const target = button(page, '选中箭头 ' + number)
    await target.click()
    await target.press('Shift+F10')
    await fillQuick(page, '这个图元是什么？')
    await button(page, '发送').click()
    await expect(agent(page).getByTestId('agent-reply').last()).toContainText('当前图元样式')
  }
  const toggle = button(page, '本次对话的图元 · 2')
  await toggle.click()
  await agent(page).getByRole('checkbox', { name: '箭头 1', exact: true }).check()
  await agent(page).getByRole('checkbox', { name: '箭头 3', exact: true }).check()
  await button(page, '第 2 轮').click()
  await expect(page.locator('#agent-turn-2')).toBeFocused()
  await expect(stage(page)).toBeVisible()
  await agent(page).getByRole('textbox').fill('哪个更粗？')
  await button(page, '发送').click()
  await expect(button(page, '历史图元 · 2 项')).toBeVisible()
  await expect(agent(page).getByTestId('agent-reply').last()).toContainText('线宽最大')
  await expect(button(page, '保留')).toBeHidden()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

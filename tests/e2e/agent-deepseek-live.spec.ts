import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { decodeProject, encodeProject } from '../../src/project/projectFile'
import { agentSelectionFixture } from '../fixtures/projects/agentSelectionFixture'

const route = '/api/agent/chat'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const confirmation = (page: Page) => page.getByRole('dialog', { name: '确认在线发送' })

async function save(page: Page) {
  const pending = page.waitForEvent('download')
  await button(page, '保存项目').click()
  return readFile((await (await pending).path())!, 'utf8')
}

test('原创三箭头经 DeepSeek 真流式回复、受限保留与一次撤销', async ({ page, baseURL: origin }, testInfo) => {
  test.skip(process.env.AGENT_REAL_DEEPSEEK_TEST !== '1', '仅在明确启用真实付费 API 时运行')
  test.setTimeout(90_000)
  const badOrigin = await page.request.post(route, { headers: { Origin: 'http://127.0.0.1:9876' }, data: {} })
  expect(badOrigin.status()).toBe(403)
  const badPayload = await page.request.post(route, { headers: { Origin: origin! }, data: { instruction: '试验', interactions: [], objects: [], pageId: 'not-allowed' } })
  expect(badPayload.status()).toBe(400)

  const requests: string[] = [], pageErrors: string[] = []
  page.on('request', request => { if (request.url() === `${origin}${route}`) requests.push(request.postData() ?? '') })
  page.on('pageerror', error => pageErrors.push(error.name))
  await page.goto('/')
  const chooser = page.waitForEvent('filechooser')
  await button(page, '打开项目').click()
  await (await chooser).setFiles({ name: 'Agent 原创小样.json', mimeType: 'application/json', buffer: Buffer.from(encodeProject(agentSelectionFixture())) })
  await expect(button(page, '选中箭头 1')).toBeVisible()
  const baseline = await save(page)
  const mark = async (object: string, text: string) => {
    await button(page, object).press('Shift+F10')
    const quick = page.getByRole('dialog', { name: '和 Agent 聊聊这个选区' })
    await quick.getByRole('textbox').fill(text)
    await quick.getByRole('button', { name: '确认', exact: true }).click()
  }
  await button(page, '选中箭头 1').click()
  await button(page, '选中箭头 2').click({ modifiers: ['Shift'] })
  await mark('选中箭头 2', '改成蓝色虚线')
  await button(page, '选中箭头 3').click()
  await mark('选中箭头 3', '第三条表示什么？')
  await button(page, 'API 配置').click()
  await page.getByRole('dialog', { name: 'API 配置' }).getByRole('button', { name: '保存并启用在线模式' }).click()
  await button(page, '核对并发送').click()
  const consent = confirmation(page)
  await expect(consent).toBeVisible()
  expect(requests).toEqual([])
  await consent.getByRole('button', { name: '取消', exact: true }).click()
  expect(requests).toEqual([])
  await button(page, '核对并发送').click()
  const shown = JSON.parse(await consent.locator('pre').innerText())
  expect(shown).toEqual({ instruction: '', interactions: [{ text: '改成蓝色虚线', refs: ['o1', 'o2'] }, { text: '第三条表示什么？', refs: ['o3'] }],
    objects: ['o1', 'o2', 'o3'].map(ref => ({ ref, type: 'arrow', style: { stroke: '#243f70', strokeWidth: 5, strokeStyle: 'solid' } })) })

  await page.locator('.agent-transcript').evaluate(log => {
    const trial = document.createElement('output')
    trial.id = 'deepseek-test-stream'; trial.hidden = true; document.body.append(trial)
    let count = 0, last = ''
    new MutationObserver(() => {
      const text = log.querySelector('[data-testid="agent-reply"]')?.textContent ?? ''
      if (text && text !== last) { last = text; trial.value = String(++count) }
    }).observe(log, { subtree: true, characterData: true, childList: true })
  })
  const onlineResponse = page.waitForResponse(response => response.url() === `${origin}${route}`, { timeout: 45_000 })
  await consent.getByRole('button', { name: '确认发送', exact: true }).click()
  const response = await onlineResponse
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/x-ndjson')
  expect(response.request().headers()['authorization']).toBeUndefined()
  await expect(button(page, '保留')).toBeVisible({ timeout: 45_000 })
  const segments = Number(await page.locator('#deepseek-test-stream').textContent())
  expect(segments).toBeGreaterThan(1)
  expect(requests.map(body => JSON.parse(body))).toEqual([{ baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', context: shown }])
  expect(await save(page)).toBe(baseline)
  await page.screenshot({ path: testInfo.outputPath('deepseek-online.png') })
  await button(page, '保留').click()
  await expect(page.getByRole('status').filter({ hasText: /^已应用到画布$/ })).toBeVisible()
  await expect(page.getByText('应用前的建议', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('deepseek-applied.png') })
  const saved = decodeProject(await save(page))
  if (!saved.ok) throw new Error(saved.code)
  expect(saved.scene.document!.pages[0].scene.objects.map(object => 'stroke' in object ? [object.stroke, object.strokeStyle] : [])).toEqual([
    ['#0000ff', 'dashed'], ['#0000ff', 'dashed'], ['#243f70', undefined],
  ])
  await button(page, '撤销').click()
  expect(await save(page)).toBe(baseline)

  await page.route(`**${route}`, intercepted => intercepted.abort())
  await page.getByRole('textbox', { name: '给 Agent 的指令' }).fill('这个流程怎么读？')
  await button(page, '核对并发送').click()
  await confirmation(page).getByRole('button', { name: '确认发送', exact: true }).click()
  await expect(page.getByText(/API 请求失败或回复中断/)).toBeVisible()
  await expect(button(page, '保留')).toBeHidden()
  expect(await save(page)).toBe(baseline)
  expect(pageErrors).toEqual([])
  console.log(`DeepSeek trial: ${segments} visible text updates, exact reviewed payload, guarded preview, commit/undo, interrupted request left file unchanged.`)
})

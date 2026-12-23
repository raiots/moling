import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import sample from '../../../fixtures/sample.json' with { type: 'json' }
import { expect, test as isolated } from '@playwright/test'
import { body, title } from './helpers'
import { row, test, tree } from './treeFixture'
import { serverURL, withServer } from './testServer'
import { humanFields } from '../../src/domain/document'

test('Copy a one-time agent token separately from the CLI command and revoke it after reload', async ({ page, context, request }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByLabel('令牌名称').fill('实验助手')
  await page.getByRole('radio', { name: /提议/ }).check()
  await page.getByRole('button', { name: '创建令牌' }).click()
  const secret = page.getByLabel('令牌明文')
  await expect(secret).toHaveText(/^mlk_[0-9a-f]{64}$/)
  const token = await secret.innerText()
  await page.getByRole('button', { name: '复制令牌' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText()) === token).toBe(true)
  const snippet = 'moling auth login --server ' + serverURL
  await expect(page.getByLabel('CLI 登录命令')).toHaveText(snippet)
  await expect(page.getByLabel('新令牌')).toContainText('--token-stdin')
  await page.getByRole('button', { name: '复制命令' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText()) === snippet).toBe(true)
  const headers = { Authorization: 'Bearer ' + token }
  expect((await request.get('/api/auth/whoami', { headers })).status()).toBe(200)
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await expect(page.getByText('实验助手')).toBeVisible()
    await page.getByLabel('新令牌').screenshot({
      path: '../bin/04-verify/cli-' + width + '.png', mask: [secret], animations: 'disabled',
    })
  }
  await page.reload()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByText('实验助手')).toBeVisible()
  await expect(secret).toHaveCount(0)
  expect((await page.locator('body').innerText()).includes(token)).toBe(false)
  await expect(page.getByText(token.slice(0, 8), { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '确认撤销' }).click()
  await expect(page.getByText('已撤销', { exact: true })).toBeVisible()
  expect((await request.get('/api/docs', { headers })).status()).toBe(401)
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    await page.screenshot({ path: '../bin/04-verify/tokens-' + width + '.png', animations: 'disabled' })
  }
})

test('Synchronize catalog and clean drafts, then retain unsaved input through conflicts and archival', async ({ page, request }) => {
  const editor = await body(page).elementHandle()
  await request.post('/api/docs', { data: { kind: 'doc', title: '远程新增' } })
  await expect(tree(page).getByText('远程新增')).toBeVisible()
  const update = async (text: string) => {
    const url = '/api/docs/draft'
    const before = await request.get(url)
    const data = humanFields({ title: text, humanDoc: { type: 'doc', content: [
      { type: 'paragraph', attrs: { id: 'p1' }, content: [{ type: 'text', text }] },
    ] } })
    expect((await request.put(url + '/human', { headers: { 'If-Match': before.headers().etag! }, data })).status()).toBe(200)
  }
  await update('远端正文')
  await expect(title(page)).toHaveValue('远端正文')
  await expect(body(page)).toHaveText('远端正文')
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await body(page).focus()
  await page.keyboard.insertText('本地输入')
  await update('再次更新')
  await expect(page.getByRole('alert')).toContainText('服务端已有新版本，当前保留本地未保存稿')
  await expect(body(page)).toContainText('本地输入')
  await page.keyboard.insertText('继续输入')
  await expect(body(page)).toContainText('继续输入')
  await page.getByText('加载服务端最新').click()
  await expect(body(page)).toHaveText('再次更新')
  const version = (await request.get('/api/docs')).headers().etag!
  expect((await request.post('/api/docs/draft/archive', { headers: { 'If-Match': version } })).status()).toBe(200)
  await expect(row(page, 'draft')).toHaveCount(0)
  await expect(page.getByText(/文稿已在其他页面归档/)).toBeVisible()
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  await row(page, 'sample').getByRole('link').click()
  await expect(body(page)).toBeEditable()
})

isolated('Require password before loading documents, reject wrong password, and revoke login on logout', async ({ page, request }, info) => {
  await withServer(request, info.outputPath('private'), async () => {
    await page.goto(serverURL)
    await expect(body(page)).toHaveCount(0)
    const password = page.getByLabel('管理员密码')
    await password.fill('incorrect')
    await password.press('Enter')
    await expect(page.getByRole('alert')).toContainText('密码错误')
    await page.screenshot({ path: '../bin/04-verify/login.png' })
    await password.fill('temporary-test-password')
    await password.press('Enter')
    await expect(body(page)).toBeEditable()
    await page.reload()
    await expect(body(page)).toBeEditable()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: '退出登录' }).click()
    await expect(password).toBeVisible()
    await expect(body(page)).toHaveCount(0)
    expect((await page.request.get(serverURL + '/api/docs')).status()).toBe(401)
  }, 'temporary-test-password')
})

test('Catch up on a new polish batch without losing selection, unsaved text or undo', async ({ page, request }, info) => {
  const created = await request.post('/api/docs', { data: { kind: 'doc', ...humanFields(sample) } })
  const doc = await created.json()
  await row(page, doc.docId).getByRole('link').click()
  await expect(title(page)).toHaveValue(sample.title)
  const editor = await body(page).elementHandle()
  const paragraph = page.locator('[data-id=p2]')
  await paragraph.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('本地')
  await page.keyboard.press('Shift+ArrowLeft')
  const snapshot = { ...doc, runs: sample.runs.map(run => ({ ...run, docId: doc.docId })) }
  const path = join(info.outputPath('library'), doc.docId + '.json')
  await writeFile(path + '.tmp', JSON.stringify(snapshot))
  await rename(path + '.tmp', path)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('收到新的 AI 润色')).toBeVisible()
  await expect(page.locator('[data-ai-widget]')).toHaveCount(2)
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('地')
  await expect(paragraph).toContainText('本地')
  await page.keyboard.press('Control+z')
  await expect(paragraph).not.toContainText('本地')
  await expect(page.getByRole('status')).not.toHaveText('版本冲突')
})

isolated('Keep the editor and retry the unsaved draft after session expiry and re-login', async ({ page, request }, info) => {
  const key = crypto.randomUUID()
  await withServer(request, info.outputPath('expired'), async () => {
    await page.goto(serverURL)
    const password = page.getByLabel('管理员密码')
    await password.fill(key)
    await password.press('Enter')
    await expect(body(page)).toBeEditable()
    const editor = await body(page).elementHandle()
    await body(page).click()
    const failed = page.waitForResponse(r => r.url().endsWith('/draft/human') && r.status() === 401)
    await page.route('**/api/docs/draft/human', async route => {
      expect((await page.request.post(serverURL + '/api/auth/logout')).ok()).toBe(true)
      await route.continue()
    }, { times: 1 })
    await page.keyboard.insertText('会话失效时保留原稿')
    await page.keyboard.press('Control+s')
    await failed
    await expect(page.getByText(/登录已过期/)).toBeVisible()
    await expect(body(page)).toHaveText('会话失效时保留原稿')
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 840 })
      await expect(password).toBeInViewport()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: '../bin/04-verify/expired-' + width + '.png', animations: 'disabled' })
    }
    await password.fill('incorrect')
    await password.press('Enter')
    await expect(page.getByText('密码错误，请重试')).toBeVisible()
    await body(page).click()
    await page.keyboard.press('End')
    await page.keyboard.insertText('，继续编辑')
    const saved = page.waitForResponse(r => r.url().endsWith('/draft/human') && r.status() === 200)
    await password.fill(key)
    await password.press('Enter')
    await saved
    await expect(password).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveText('已保存')
    expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
    const doc = await page.request.get(serverURL + '/api/docs/draft')
    expect((await doc.json()).humanMarkdown).toContain('会话失效时保留原稿，继续编辑')
    await page.reload()
    await expect(body(page)).toHaveText('会话失效时保留原稿，继续编辑')
  }, key)
})

test('Abort archive if another client moves a child into the subtree during the pre-archive save', async ({ page, request }) => {
  const archives: string[] = []
  page.on('request', req => {
    if (req.url().endsWith('/archive')) archives.push(req.url())
  })
  await page.route('**/api/docs/draft/human', async route => {
    const version = (await request.get('/api/docs')).headers().etag!
    const moved = await request.post('/api/docs/sensor-grid/move', {
      headers: { 'If-Match': version }, data: { parentId: 'draft', index: 0 },
    })
    expect(moved.status()).toBe(200)
    await route.continue()
  }, { times: 1 })
  await body(page).click()
  await page.keyboard.insertText('归档前应先保存')
  await row(page, 'draft').hover()
  await row(page, 'draft').getByRole('button', { name: /页面菜单/ }).click()
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(page.getByText('目录结构已更新，请重新确认归档范围')).toBeVisible()
  expect(archives).toEqual([])
  await expect(row(page, 'sensor-grid')).toHaveAttribute('data-depth', '2')
  expect((await (await request.get('/api/docs/draft')).json()).humanMarkdown).toContain('归档前应先保存')
  expect((await (await request.get('/api/docs/sensor-grid')).json()).parentId).toBe('draft')
})

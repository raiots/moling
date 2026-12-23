import { expect } from '@playwright/test'
import { body, title } from './helpers'
import { path, previewProposal, proposal, row, test, tree, viewButton } from './treeFixture'

test('从审阅列表确认不切稿，待审计数自动隐藏', async ({ page }) => {
  const editor = await body(page).elementHandle()
  await viewButton(page, 'AI').click()
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '2')
  await expect(viewButton(page, 'AI')).toHaveText('AI')
  await expect(page.getByText('当前没有待确认的 AI 提案')).toBeVisible()
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await row(page, 'draft').getByRole('link').click()
  await expect(title(page)).toHaveValue('')
})

test('提案可直接改选根目录', async ({ page }) => {
  await previewProposal(page)
  await page.getByRole('button', { name: '改选位置' }).click()
  await expect(page.getByRole('menuitem', { name: /测点布设记录/ })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '根目录' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '1')
  await expect(path(page)).toHaveText(proposal)
})

test('忽略提案返回上一篇，刷新后不再出现在目录或待审列表', async ({ page }) => {
  await tree(page).getByText('测点布设记录').click()
  await expect(title(page)).toHaveValue('测点布设记录')
  await previewProposal(page)
  await page.getByRole('button', { name: '忽略' }).click()
  await expect(title(page)).toHaveValue('测点布设记录')
  await page.reload()
  await expect(title(page)).toHaveValue('测点布设记录')
  await expect(viewButton(page, 'AI')).toHaveText('AI')
  await expect(tree(page).getByText(proposal)).toHaveCount(0)
})

test('桌面停靠与窄屏抽屉，深浅色目录与提案不超出视口', async ({ page }) => {
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 840 })
    if (width < 1024) {
      await expect(page.getByRole('button', { name: '文稿目录' })).toHaveAttribute('aria-expanded', 'false')
      await page.keyboard.press('Control+Backslash')
    }
    const panel = page.getByRole('dialog')
    await expect(panel).toBeVisible()
    const capture = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ animations: 'disabled', path: '../bin/07-tree/' + name + '-' + width + '.png' })
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(row(page, 'sensor-grid')).toBeInViewport()
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await capture('tree-' + colorScheme)
    }
    await previewProposal(page)
    if (width < 1024) await expect(panel).toBeHidden()
    await expect(body(page)).toHaveAttribute('contenteditable', 'false')
    await capture('proposal-dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await capture('proposal-light')
    if (width === 1440) await page.keyboard.press('Escape')
  }
})

test('其他窗口先确认时读取最新提案状态，保留实际归属', async ({ page, request }) => {
  await previewProposal(page)
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  const url = '/api/docs/ai-inbox-1'
  const version = (await request.get(url)).headers().etag!
  const response = await request.post(url + '/approve', {
    headers: { 'If-Match': version }, data: { parentId: null },
  })
  expect(response.ok()).toBe(true)
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(page.getByText('目录已在其他页面更新，已刷新最新结构')).toBeVisible()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '1')
  await expect(body(page)).toHaveAttribute('contenteditable', 'true')
  await expect(page.getByRole('button', { name: '确认放入' })).toHaveCount(0)
})

test('另一窗口已归档的提案从旧待审列表移除，保留正在阅读的稿件', async ({ page, request }) => {
  const url = '/api/docs/ai-inbox-1'
  const version = (await request.get(url)).headers().etag!
  const response = await request.post(url + '/archive', { headers: { 'If-Match': version }, data: {} })
  expect(response.ok()).toBe(true)
  const editor = await body(page).elementHandle()
  await viewButton(page, 'AI').click()
  await page.getByRole('heading', { name: proposal }).click()
  await expect(viewButton(page, 'AI')).toHaveText('AI')
  await expect(page.getByText('当前没有待确认的 AI 提案')).toBeVisible()
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await row(page, 'draft').getByRole('link').click()
  await expect(title(page)).toHaveValue('')
  await expect(tree(page).getByText(proposal)).toHaveCount(0)
})

import { expect } from '@playwright/test'
import { body, title } from './helpers'
import { path, previewProposal, proposal, row, test, tree, viewButton } from './treeFixture'

test('Approve from the review list without switching documents and hide the empty count', async ({ page }) => {
  const editor = await body(page).elementHandle()
  await viewButton(page, '审稿箱').click()
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '2')
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
  await expect(page.getByText('当前没有待审文稿')).toBeVisible()
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await row(page, 'draft').getByRole('link').click()
  await expect(title(page)).toHaveValue('')
})

test('Allow proposals to be placed at the root', async ({ page }) => {
  await previewProposal(page)
  await page.getByRole('button', { name: '改选位置' }).click()
  await expect(page.getByRole('menuitem', { name: /测点布设记录/ })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '根目录' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '1')
  await expect(path(page)).toHaveText(proposal)
})

test('Return to the previous document after dismissal and exclude the proposal from the tree and queue after reload', async ({ page }) => {
  await tree(page).getByText('测点布设记录').click()
  await expect(title(page)).toHaveValue('测点布设记录')
  await previewProposal(page)
  await page.getByRole('button', { name: '忽略' }).click()
  await expect(title(page)).toHaveValue('测点布设记录')
  await page.reload()
  await expect(title(page)).toHaveValue('测点布设记录')
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
  await expect(tree(page).getByText(proposal)).toHaveCount(0)
})

test('Fit both themes and proposals in the desktop sidebar and narrow drawer', async ({ page }) => {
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

test('Refresh proposal status and retain actual placement after approval in another window', async ({ page, request }) => {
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

test('Remove proposals archived elsewhere from the stale queue without changing the open document', async ({ page, request }) => {
  const url = '/api/docs/ai-inbox-1'
  const version = (await request.get(url)).headers().etag!
  const response = await request.post(url + '/archive', { headers: { 'If-Match': version }, data: {} })
  expect(response.ok()).toBe(true)
  const editor = await body(page).elementHandle()
  await viewButton(page, '审稿箱').click()
  await page.getByRole('heading', { name: proposal }).click()
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
  await expect(page.getByText('当前没有待审文稿')).toBeVisible()
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await row(page, 'draft').getByRole('link').click()
  await expect(title(page)).toHaveValue('')
  await expect(tree(page).getByText(proposal)).toHaveCount(0)
})

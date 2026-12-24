import { expect, type Page } from '@playwright/test'
import { body, save, title } from './helpers'
import { captureDelight, path, previewProposal, proposal, row, test, tree, viewButton } from './treeFixture'

const search = (page: Page) => page.getByRole('searchbox', { name: '搜索' })
const review = (page: Page) => page.getByRole('region', { name: '审稿箱' })
const directory = (page: Page) => page.getByRole('dialog', { name: '文稿目录' })
const sample = '机翼载荷反演笔记'
const views = ['搜索', '随记', '审稿箱']

async function capture(page: Page, name: string) {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await directory(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: '../bin/10-outline/outline-' + name + '.png', animations: 'disabled' })
}

test('Stack Moling and three views above the persistent tree on desktop and in the mobile drawer', async ({ page }) => {
  await row(page, 'sample').getByRole('link').click()
  await expect(title(page)).toHaveValue(sample)
  const panel = directory(page)
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 840 })
    if (width === 375) await page.getByRole('button', { name: '文稿目录' }).click()
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('tablist')).toHaveCount(0)
    await expect(panel.locator('details')).toHaveCount(0)
    await expect(panel.getByRole('navigation', { name: '视图' }).getByRole('button')).toHaveCount(3)
    const elements = [panel.getByText('Moling'), ...views.map(name => viewButton(page, name)), tree(page)]
    let bottom = 0
    for (const item of elements) {
      await expect(item).toBeInViewport()
      const box = (await item.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(bottom)
      bottom = box.y + box.height
    }
    await expect(viewButton(page, '搜索')).toHaveText('搜索')
    await expect(viewButton(page, '随记')).toHaveText('随记')
    await expect(viewButton(page, '审稿箱')).toHaveText(/审稿箱\s*1/)
    if (width === 375) {
      await capture(page, 'mobile-375')
      await panel.getByRole('button', { name: '文稿目录' }).click()
      await expect(panel).toBeHidden()
      continue
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await capture(page, 'doc-' + colorScheme + '-1440')
      await captureDelight(page, 'book-icons-' + colorScheme + '-1440')
    }
    await page.emulateMedia({ colorScheme: 'light' })
  }
})

test('Highlight one view and preserve the editor, selection, reading position, and undo history on return', async ({ page }) => {
  const editor = await body(page).elementHandle()
  await body(page).focus()
  await page.keyboard.insertText('原稿'.repeat(1200) + '选区')
  await page.keyboard.press('Shift+ArrowLeft')
  await save(page)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500)
  const top = await page.evaluate(() => scrollY)
  for (const name of [...views, '设置']) {
    const entry = directory(page).getByRole('button', { name, exact: true })
    await entry.click()
    await expect(path(page)).toHaveText(name)
    await expect(entry).toHaveAttribute('aria-current', 'page')
    await expect(directory(page).locator('[aria-current=page]')).toHaveCount(1)
    await expect(tree(page).locator('[aria-current=true]')).toHaveCount(0)
    await expect(row(page, 'sensor-grid')).toBeVisible()
    const header = page.getByRole('banner')
    await expect(header.getByRole('status')).toHaveCount(0)
    await expect(header.getByRole('radiogroup', { name: '阅读模式' })).toHaveCount(0)
    await expect(header.getByRole('button', { name: '更多操作' })).toHaveCount(0)
    await expect(header.getByText('⋯')).toHaveCount(0)
    await row(page, 'draft').getByRole('link').click()
    await expect(body(page)).toBeFocused()
    expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
    await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('区')
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(top)
  }
  await page.keyboard.press('Control+z')
  await expect(body(page)).toHaveText('')
  for (const [index, id] of ['sample', 'sensor-grid', 'wing-modes'].entries()) {
    await viewButton(page, views[index]!).click()
    await expect(path(page)).toHaveText(views[index]!)
    await row(page, id).getByRole('link').click()
    await expect(row(page, id).getByRole('link')).toHaveAttribute('aria-current', 'true')
    await expect(title(page)).toHaveValue(await row(page, id).getByRole('link').innerText())
  }
})

test('Keep the editor link shortcut, skip search during composition, and enable search outside the editor', async ({ page }) => {
  await body(page).focus()
  await page.keyboard.press('Control+k')
  await expect(page.getByLabel('链接地址')).toBeFocused()
  await page.keyboard.press('Escape')
  await body(page).dispatchEvent('keydown', { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, isComposing: true })
  await expect(body(page)).toBeFocused()
  await page.keyboard.press('Control+Shift+k')
  await expect(search(page)).toBeFocused()
  await row(page, 'draft').getByRole('link').click()
  await title(page).focus()
  await page.keyboard.press('Control+k')
  await expect(search(page)).toBeFocused()
  await search(page).fill('关键词')
  await page.keyboard.press('Escape')
  await expect(search(page)).toHaveValue('')
})

test('Search Chinese keywords and tags, open documents and memos, and label pending proposals and exclude archived items', async ({ page }) => {
  await viewButton(page, '随记').click()
  await expect(page.getByRole('main')).toContainText('下次反演')
  await capture(page, 'timeline-1440')
  const hits = page.getByRole('listitem')
  await viewButton(page, '搜索').click()
  await search(page).fill('反演')
  await expect(hits).toHaveCount(4)
  await expect(hits.filter({ hasText: proposal })).toContainText('待审文稿')
  await expect(hits.filter({ hasText: sample }).first().locator('mark').first()).toHaveText('反演')
  await expect(page.getByRole('group', { name: '类型筛选' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: /^(全部|文稿|随记)$/ })).toHaveCount(0)
  await expect(hits.filter({ hasText: '下次反演' })).toHaveCount(1)
  await capture(page, 'search-1440')
  await captureDelight(page, 'search-unified-1440')
  await hits.filter({ hasText: '振型截断与病态性' }).click()
  await expect(path(page)).toHaveText(sample + ' / 振型截断与病态性')
  await row(page, 'draft').getByRole('link').click()
  await expect(path(page)).toHaveText('空白稿')
  await viewButton(page, '搜索').click()
  await search(page).fill('#载荷反演')
  await expect(hits).toHaveCount(4)
  await expect(hits.filter({ hasText: proposal })).toContainText('待审文稿')
  await row(page, 'wing-modes').hover()
  await row(page, 'wing-modes').getByRole('button', { name: /页面菜单/ }).click()
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(hits).toHaveCount(3)
  await expect(hits.filter({ hasText: '振型截断与病态性' })).toHaveCount(0)
  await expect(hits.filter({ hasText: sample })).toHaveCount(1)
  await hits.filter({ hasText: '下次反演' }).click()
  await expect(body(page)).toContainText('下次反演')
  await path(page).getByRole('button', { name: '随记' }).click()
  await expect(page.getByRole('main', { name: '随记时间流' })).toContainText('下次反演')
})

test('List only pending proposals, expand the parent on approval, and keep edited documents out of the queue', async ({ page, request }) => {
  await viewButton(page, '审稿箱').click()
  const ai = review(page)
  await expect(ai).toContainText('建议放入「' + sample + '」')
  await expect(ai.getByRole('heading', { name: proposal })).toBeVisible()
  await expect(ai.getByRole('heading', { level: 1 })).toHaveText('审稿箱')
  await expect(ai.getByRole('group', { name: '审阅列表' })).toHaveCount(0)
  await expect(ai.getByRole('button', { name: /AI 与协作|待确认/ })).toHaveCount(0)
  await capture(page, 'ai-1440')
  await captureDelight(page, 'review-box-1440')
  await row(page, 'sample').getByRole('button', { name: /收起/ }).click()
  await ai.getByRole('button', { name: '确认放入' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '2')
  await expect(row(page, 'ai-inbox-1')).toBeVisible()
  expect((await (await request.get('/api/docs/ai-inbox-1')).json()).parentId).toBe('sample')
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
  await expect(ai).toContainText('当前没有待审文稿')
  await row(page, 'ai-inbox-1').getByRole('link').click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('人工编辑')
  await viewButton(page, '审稿箱').click()
  await expect(ai.getByRole('article')).toHaveCount(0)
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-authorship', 'mixed')
})

test('Dismiss after returning from preview and update the list and count without leaving review', async ({ page }) => {
  await previewProposal(page)
  await path(page).getByRole('button', { name: '审稿箱' }).click()
  await review(page).getByRole('button', { name: '忽略' }).click()
  await expect(review(page)).toContainText('当前没有待审文稿')
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
  await expect(tree(page)).not.toContainText(proposal)
  await row(page, 'draft').getByRole('link').click()
  await expect(title(page)).toHaveValue('')
})

test('Expand ancestors and open the third-level path after selecting a second-level parent', async ({ page }) => {
  await row(page, 'sample').getByRole('button', { name: /收起/ }).click()
  await viewButton(page, '审稿箱').click()
  await review(page).getByRole('button', { name: '改选位置' }).click()
  await page.getByRole('menuitem', { name: /振型截断与病态性/ }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '3')
  await row(page, 'ai-inbox-1').getByRole('link').click()
  await expect(path(page)).toHaveText(sample + ' / 振型截断与病态性 / ' + proposal)
})

test('Reject stale approvals and automatically refresh actual placement after approval in another window', async ({ page, request }) => {
  await viewButton(page, '审稿箱').click()
  const url = '/api/docs/ai-inbox-1'
  const version = (await request.get(url)).headers().etag!
  expect((await request.post(url + '/approve', { headers: { 'If-Match': version }, data: { parentId: null } })).ok()).toBe(true)
  const stale = await request.post(url + '/approve', { headers: { 'If-Match': version }, data: {} })
  expect(stale.status()).toBe(412)
  await expect(review(page)).toContainText('当前没有待审文稿')
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '1')
  await expect(review(page).getByRole('article')).toHaveCount(0)
})

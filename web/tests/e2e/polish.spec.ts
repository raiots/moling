import { readFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { body, downloadText, save, title } from './helpers'
import { path, row, test, tree, viewButton } from './treeFixture'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

const directory = (page: Page) => page.getByRole('dialog', { name: '文稿目录' })
const toggle = (page: Page) => page.getByRole('button', { name: '文稿目录' })
const more = (page: Page) => page.getByRole('button', { name: '更多操作' })

async function capture(page: Page, name: string) {
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '../bin/09-ux-polish/' + name + '.png', animations: 'disabled' })
}

async function pageMenu(page: Page, id: string) {
  await row(page, id).hover()
  await row(page, id).getByRole('button', { name: /页面菜单/ }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['归档页面'])
  await expect(page.getByText('删除页面', { exact: true })).toHaveCount(0)
}

for (const width of [1440, 1280, 1024, 768, 375]) {
  test(width + ' px initial load, tree toggling, and desktop preferences', async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    await page.goto('/?doc=sensor-grid')
    await expect(title(page)).toHaveValue('测点布设记录')
    const panel = directory(page)
    if (width < 1024) {
      await expect(panel).toBeHidden()
      if (width === 375) await capture(page, 'mobile-375')
      await toggle(page).click()
      await expect(panel).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await page.keyboard.press('Control+Backslash')
      await expect(panel).toBeVisible()
      await page.mouse.click(width - 6, 250)
      await expect(panel).toBeHidden()
      return
    }
    await expect(panel).toBeVisible()
    const bounds = (await panel.boundingBox())!
    expect(bounds.width).toBeGreaterThanOrEqual(268)
    expect(bounds.width).toBeLessThanOrEqual(280)
    for (const role of ['main', 'banner'] as const) {
      expect(bounds.x + bounds.width).toBeLessThanOrEqual((await page.getByRole(role).boundingBox())!.x)
    }
    await toggle(page).click()
    await expect(panel).toBeHidden()
    await page.reload()
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Control+Backslash')
    await expect(panel).toBeVisible()
    await page.reload()
    await expect(panel).toBeVisible()
  })
}

test('Highlight three-level paths and indentation, navigate to ancestors, and export only human content', async ({ page }) => {
  await row(page, 'sensor-grid').getByRole('link').click()
  const nav = page.getByRole('navigation', { name: '文稿路径' })
  await expect(nav).toHaveText('机翼载荷反演笔记 / 振型截断与病态性 / 测点布设记录')
  await expect(nav).not.toContainText('随笔 /')
  await expect(nav.getByRole('button')).toHaveText(['机翼载荷反演笔记', '振型截断与病态性'])
  await expect(nav.locator('span[aria-current=page]')).toHaveText('测点布设记录')
  const left = (id: string) => row(page, id).evaluate(el => el.getBoundingClientRect().left)
  expect(await left('sensor-grid')).toBeGreaterThan(await left('wing-modes'))
  expect(await left('wing-modes')).toBeGreaterThan(await left('sample'))
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await capture(page, 'desktop-two-col-' + colorScheme + '-1440')
  }
  await page.emulateMedia({ colorScheme: 'light' })
  await pageMenu(page, 'sensor-grid')
  await capture(page, 'page-menu-1440')
  await page.keyboard.press('Escape')
  await nav.getByRole('button', { name: sample.title }).click()
  await expect(row(page, 'sample').getByRole('link')).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('radio', { name: '对照' })).toBeChecked()
  await more(page).click()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText(['导出 Markdown'])
  await expect(menu).not.toContainText('导出人工 Markdown')
  await expect(menu).toHaveText('导出 Markdown')
  await expect(menu).toBeInViewport({ ratio: 1 })
  await capture(page, 'top-more-menu-1440')
  const text = await downloadText(page, () => menu.getByText('导出 Markdown').click())
  expect(text).toBe(sample.humanMarkdown)
  for (const group of sample.runs[0]!.groups) expect(text).not.toContain(group.outputs[0]!.text)
})

test('Navigate dark timeline filters by keyboard and hide export in the timeline', async ({ page }) => {
  await viewButton(page, '随记').click()
  await expect(page.locator('article p button')).toHaveCount(2)
  await page.emulateMedia({ colorScheme: 'dark' })
  await capture(page, 'timeline-dark-1440')
  const trigger = page.getByRole('button', { name: '来源筛选' })
  await trigger.click()
  await expect(page.getByRole('menuitemradio', { checked: true })).toContainText('✓')
  await capture(page, 'timeline-custom-menu-1440')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitemradio').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(more(page)).toHaveCount(0)
})

test('Archive the active subtree, retain files, and switch documents across reload', async ({ page, request }) => {
  await row(page, 'sensor-grid').getByRole('link').click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('归档前的修改')
  await pageMenu(page, 'wing-modes')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(row(page, 'wing-modes')).toHaveCount(0)
  await expect(title(page)).toHaveValue(sample.title)
  await page.reload()
  await expect(tree(page).locator('[data-page]')).toHaveCount(2)
  const archived = await (await request.get('/api/docs/sensor-grid')).json()
  expect(archived.reviewStatus).toBe('archived')
  expect(archived.humanMarkdown).toContain('归档前的修改')
})

test('Archive entire subtrees, exclude archived files from navigation and search, and create a draft when the tree empties', async ({ page, request }, info) => {
  await row(page, 'sample').getByRole('link').click()
  await expect(title(page)).toHaveValue(sample.title)
  await pageMenu(page, 'sample')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(row(page, 'draft').getByRole('link')).toHaveAttribute('aria-current', 'true')
  await page.reload()
  await expect(tree(page).locator('[data-page]')).toHaveCount(1)
  await viewButton(page, '搜索').click()
  for (const id of ['sample', 'wing-modes', 'sensor-grid']) {
    const archived = JSON.parse(await readFile(info.outputPath('library', id + '.json'), 'utf8'))
    expect(archived).toMatchObject({ docId: id, reviewStatus: 'archived' })
    expect(await (await request.get('/api/docs/' + id)).json()).toEqual(archived)
    await page.getByRole('searchbox').fill(archived.title)
    await expect(page.getByRole('status')).toHaveText('没有找到匹配的内容')
  }
  await row(page, 'draft').getByRole('link').click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('归档前的修改')
  await pageMenu(page, 'draft')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(path(page)).toHaveText('未命名文稿')
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('新建后继续编辑')
  await save(page)
  await page.reload()
  await expect(body(page)).toHaveText('新建后继续编辑')
  await expect(row(page, 'draft')).toHaveCount(0)
})

test('Preserve the subtree and active document when a new child conflicts with archival', async ({ page, request }) => {
  await pageMenu(page, 'sample')
  const child = await request.post('/api/docs', { data: { kind: 'doc', title: '新增子页', parentId: 'sample' } })
  expect(child.ok()).toBe(true)
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(page.getByRole('alert')).toContainText('目录已在其他页面更新')
  await expect(tree(page).getByText('新增子页')).toBeVisible()
  await expect(row(page, 'draft').getByRole('link')).toHaveAttribute('aria-current', 'true')
})

test('Skip all descendants and open the next document after archiving the active parent', async ({ page, request }) => {
  const next = await request.post('/api/docs', { data: { kind: 'doc', title: '下一篇文稿' } })
  expect(next.ok()).toBe(true)
  await page.goto('/?doc=sample')
  await expect(title(page)).toHaveValue(sample.title)
  await pageMenu(page, 'sample')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(title(page)).toHaveValue('下一篇文稿')
  await expect(row(page, (await next.json()).docId).getByRole('link')).toHaveAttribute('aria-current', 'true')
})

test('Preserve the editor, refresh ordering versions, and save after archiving a neighboring page', async ({ page, request }) => {
  await row(page, 'sample').getByRole('link').click()
  await expect(title(page)).toHaveValue(sample.title)
  const editor = await body(page).elementHandle()
  await pageMenu(page, 'draft')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(row(page, 'draft')).toHaveCount(0)
  expect(await editor!.evaluate(el => el.isConnected)).toBe(true)
  await title(page).fill('重排后的文稿')
  await save(page)
  const saved = await (await request.get('/api/docs/sample')).json()
  expect(saved).toMatchObject({ title: '重排后的文稿', sortOrder: 0, revision: 'rev-3' })
})

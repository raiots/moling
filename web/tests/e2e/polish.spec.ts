import { expect, type Page } from '@playwright/test'
import { body, downloadText, save, title } from './helpers'
import { path, row, test, tree } from './treeFixture'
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
  await expect(page.getByRole('menuitem')).toHaveText(['归档页面', '删除页面'])
}

for (const width of [1440, 1280, 1024, 768, 375]) {
  test(width + ' px 首次加载、切换目录与桌面偏好', async ({ page }) => {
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

test('三级路径与缩进高亮，点击祖先回到示例，精简菜单仅导出人工内容', async ({ page }) => {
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
  await expect(page.getByRole('button', { name: /^阅读模式/ })).toHaveText('对照')
  await more(page).click()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem')).toHaveText(['导出 Markdown'])
  await expect(menu).not.toContainText('导出人工 Markdown')
  for (const label of ['外观', '聚焦效果']) await expect(menu.getByText(label)).toBeVisible()
  await expect(menu).toBeInViewport({ ratio: 1 })
  await capture(page, 'top-more-menu-1440')
  const text = await downloadText(page, () => menu.getByText('导出 Markdown').click())
  expect(text).toBe(sample.humanMarkdown)
  for (const group of sample.runs[0]!.groups) expect(text).not.toContain(group.outputs[0]!.text)
})

test('深色时间流筛选菜单支持键盘，时间流隐藏导出', async ({ page }) => {
  await page.getByRole('tab', { name: /随记/ }).click()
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
  await more(page).click()
  await expect(page.getByRole('menu')).not.toContainText('导出')
})

test('归档当前稿所在子树，保留磁盘稿并切换文稿，刷新不复现', async ({ page, request }) => {
  await row(page, 'sensor-grid').getByRole('link').click()
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('归档前的修改')
  await pageMenu(page, 'wing-modes')
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(row(page, 'wing-modes')).toHaveCount(0)
  await expect(title(page)).not.toHaveValue('测点布设记录')
  await page.reload()
  await expect(tree(page).locator('[data-page]')).toHaveCount(2)
  const archived = await (await request.get('/api/docs/sensor-grid')).json()
  expect(archived.reviewStatus).toBe('archived')
  expect(archived.humanMarkdown).toContain('归档前的修改')
})

test('子树删除确认与取消、清空后自动创建空白稿、刷新和 404', async ({ page, request }) => {
  await row(page, 'sample').getByRole('link').click()
  await expect(title(page)).toHaveValue(sample.title)
  const dialog = page.getByRole('dialog', { name: '删除页面' })
  async function confirm(id: string, count: number) {
    await pageMenu(page, id)
    await page.getByRole('menuitem', { name: '删除页面' }).click()
    await expect(dialog).toContainText('删除后不可恢复')
    await expect(dialog).toContainText(count + ' 个子页面')
  }
  await confirm('sample', 2)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(row(page, 'sample')).toBeVisible()
  await confirm('sample', 2)
  await dialog.getByRole('button', { name: '删除页面' }).click()
  await expect(row(page, 'draft').getByRole('link')).toHaveAttribute('aria-current', 'true')
  await page.reload()
  await expect(tree(page).locator('[data-page]')).toHaveCount(1)
  for (const id of ['sample', 'wing-modes', 'sensor-grid']) expect((await request.get('/api/docs/' + id)).status()).toBe(404)
  await body(page).focus()
  await page.keyboard.insertText('删除前的修改')
  await confirm('draft', 0)
  await dialog.getByRole('button', { name: '删除页面' }).click()
  await expect(path(page)).toHaveText('未命名文稿')
  await expect(body(page)).toBeFocused()
  await page.keyboard.insertText('新建后继续编辑')
  await save(page)
  await page.reload()
  await expect(body(page)).toHaveText('新建后继续编辑')
  await expect(row(page, 'draft')).toHaveCount(0)
})

test('删除确认期间新增子页产生冲突，保留整个子树和当前稿', async ({ page, request }) => {
  await pageMenu(page, 'sample')
  await page.getByRole('menuitem', { name: '删除页面' }).click()
  const child = await request.post('/api/docs', { data: { kind: 'doc', title: '新增子页', parentId: 'sample' } })
  expect(child.ok()).toBe(true)
  await page.getByRole('dialog', { name: '删除页面' }).getByRole('button', { name: '删除页面' }).click()
  await expect(page.getByRole('alert')).toContainText('目录已在其他页面更新')
  await expect(tree(page).getByText('新增子页')).toBeVisible()
  await expect(row(page, 'draft').getByRole('link')).toHaveAttribute('aria-current', 'true')
})

test('归档相邻页面后保持当前编辑器、更新排序版本并能继续保存', async ({ page, request }) => {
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

import { expect } from '@playwright/test'
import { test, body, openPage, menu, save, downloadText } from './helpers'
import { capture, currentMode, openSample, switchMode } from './reviewHelpers'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

test.beforeEach(async ({ page }) => openSample(page))

test('Remember modes per document, show only available AI results, and return from empty drafts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 840 })
  await switchMode(page, '只看 AI')
  await expect(page.locator('article')).toHaveAttribute('inert', '')
  await expect(page.locator('article')).toHaveAttribute('aria-hidden', 'true')
  await expect(body(page)).toHaveCount(0)
  const outputs = page.locator('section [data-output-id]')
  await expect(outputs).toHaveCount(2)
  await expect(outputs.first()).toHaveAttribute('data-output-id', 'a1')
  await expect(outputs.last()).toHaveAttribute('data-output-id', 'a2')
  await expect(page.locator('section')).not.toContainText('同一张纸')
  await expect(page.locator('footer')).toHaveText(sample.runs[0]!.label)
  await capture(page, 'ai-only-1440')
  const markdown = await downloadText(page, () => menu(page, '导出 Markdown'))
  expect(markdown).toBe(sample.humanMarkdown)
  await page.reload()
  await expect(currentMode(page)).toHaveAccessibleName('只看 AI')
  await openPage(page, 'draft')
  await expect(currentMode(page)).toHaveAccessibleName('只看我')
  await switchMode(page, '只看 AI')
  await expect(page.locator('footer, [data-output-id]')).toHaveCount(0)
  await capture(page, 'ai-only-empty-1440')
  await page.getByRole('button', { name: '返回原稿' }).click()
  await expect(body(page)).toBeFocused()
  await openPage(page, 'sample')
  await expect(currentMode(page)).toHaveAccessibleName('只看 AI')
})

test('Mark only the second revision stale after editing paragraph three and keep snapshots out of the draft', async ({ page }) => {
  const p3 = page.locator('[data-id=p3]')
  await p3.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('还需要哪些测量？')
  await save(page)
  const snapshot = async () => (await page.request.get('/api/docs/sample')).json()
  const before = await snapshot()
  const group = page.locator('[data-group-id=g2]')
  for (const mode of ['对照', '只看 AI']) {
    if (mode !== '对照') await switchMode(page, mode)
    await expect(page.getByText('基于旧稿')).toHaveCount(1)
    await expect(group).toContainText('基于旧稿')
    await group.getByRole('button', { name: '查看旧版' }).click()
    await expect(group.getByText(sample.humanDoc.content[2]!.content[0]!.text, { exact: true })).toBeVisible()
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 900 })
      await group.scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await capture(page, 'stale-' + (mode === '对照' ? 'compare' : 'ai') + '-' + width)
    }
    await group.getByRole('button', { name: '收起旧版' }).click()
  }
  await expect(page.getByRole('status')).toHaveText('已保存')
  expect(await snapshot()).toEqual(before)
})

test('Preserve editor, selection, text, and revision across three modes and undo only the last edit', async ({ page }) => {
  const root = await body(page).elementHandle()
  const p3 = page.locator('[data-id=p3]')
  await p3.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('批注')
  await page.keyboard.press('Shift+ArrowLeft')
  await save(page)
  const snapshot = async () => (await page.request.get('/api/docs/sample')).json()
  const before = await snapshot()
  for (const name of ['只看 AI', '只看我', '对照']) {
    await switchMode(page, name)
    await expect(currentMode(page)).toHaveAccessibleName(name)
    await expect(page.getByRole('status')).toHaveText('已保存')
    expect(await root!.evaluate(node => node === document.querySelector('.ProseMirror'))).toBe(true)
  }
  await expect(body(page)).toBeFocused()
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('注')
  expect(await snapshot()).toEqual(before)
  await page.keyboard.press('Control+z')
  await expect(p3).toHaveText(sample.humanDoc.content[2]!.content[0]!.text)
  await expect(page.getByText('基于旧稿')).toHaveCount(0)
})

test('Defer switching during composition and limit paragraph splits and merges to human text', async ({ page }) => {
  const first = page.locator('[data-id=p1]')
  await first.click()
  await page.keyboard.press('End')
  await body(page).dispatchEvent('compositionstart')
  await switchMode(page, '只看我')
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await body(page).dispatchEvent('compositionend')
  await expect(currentMode(page)).toHaveAccessibleName('只看我')
  await switchMode(page, '对照')
  await expect(body(page)).toBeFocused()
  await page.keyboard.press('Enter')
  const paragraphs = body(page).locator('p')
  await expect(paragraphs).toHaveCount(4)
  const id = await paragraphs.nth(1).getAttribute('data-id')
  expect(id).toBeTruthy()
  expect(['p1', 'p2', 'p3']).not.toContain(id)
  await page.keyboard.insertText('新段')
  await expect(paragraphs.nth(1)).toHaveText('新段')
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  await expect(paragraphs).toHaveCount(3)
  await expect(first).toContainText('新段')
  await expect(page.locator('[data-group-id=g1]')).toContainText('基于旧稿')
})

test('Exclude inline AI revisions from partial cross-paragraph copies and export the original draft', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  for (const mode of ['对照', '只看我']) {
    if (mode !== '对照') await switchMode(page, mode)
    const markdown = await downloadText(page, () => menu(page, '导出 Markdown'))
    expect(markdown).toBe(sample.humanMarkdown)
    await page.evaluate(() => navigator.clipboard.writeText('未复制'))
    await currentMode(page).focus()
    await page.evaluate(() => {
      const first = document.querySelector('[data-id=p1]')!.firstChild!
      const last = document.querySelector('[data-id=p3]')!.firstChild!
      getSelection()!.setBaseAndExtent(first, 3, last, 10)
    })
    await page.keyboard.press('Control+c')
    const copied = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read()
      return Promise.all(item!.types.filter(t => t.startsWith('text/')).map(async t => (await item!.getType(t)).text()))
    })
    expect(copied).toHaveLength(2)
    for (const text of copied) {
      expect(text).not.toContain('已知广义力')
      expect(text).toContain('同一张纸')
      expect(text).toContain('知道了广义力，能反推')
    }
  }
})

test('Require reassociation after merging away a source ID and restore the revision on undo', async ({ page }) => {
  const third = page.locator('[data-id=p3]')
  await third.click({ position: { x: 2, y: 14 } })
  await page.keyboard.press('Backspace')
  await expect(third).toHaveCount(0)
  await expect(page.locator('[data-ai-widget]')).toHaveCount(1)
  await page.getByRole('button', { name: /待重新关联/ }).click()
  await expect(page.locator('[data-output-id=a2]')).toContainText('待重新关联')
  await switchMode(page, '对照')
  await page.keyboard.press('Control+z')
  await expect(third).toBeVisible()
  await expect(page.locator('[data-ai-widget]')).toHaveCount(2)
  await expect(page.getByText(/待重新关联/)).toHaveCount(0)
})

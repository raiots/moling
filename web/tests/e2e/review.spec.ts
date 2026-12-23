import { expect } from '@playwright/test'
import { test, body, openPage, menu, save, downloadText } from './helpers'
import { capture, modeButton, openSample, switchMode } from './reviewHelpers'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

test.beforeEach(async ({ page }) => openSample(page))

test('键盘菜单与每篇稿件的模式记忆，只看 AI 只显示实际结果，空稿可返回', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 840 })
  await modeButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio')).toHaveCount(5)
  await capture(page, 'mode-menu-1440')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitemradio').nth(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(modeButton(page)).toBeFocused()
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
  await expect(modeButton(page)).toHaveText('只看 AI')
  await openPage(page, 'draft')
  await expect(modeButton(page)).toHaveText('只看我')
  await switchMode(page, '只看 AI')
  await expect(page.locator('footer, [data-output-id]')).toHaveCount(0)
  await capture(page, 'ai-only-empty-1440')
  await page.getByRole('button', { name: '返回原稿' }).click()
  await expect(body(page)).toBeFocused()
  await openPage(page, 'sample')
  await expect(modeButton(page)).toHaveText('只看 AI')
})

test('只改第三段，仅第二条润色基于旧稿，展开快照不写入原稿', async ({ page }) => {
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

test('切换五种模式保持编辑器、选区、正文与修订，撤销仅删除上次编辑', async ({ page }) => {
  const root = await body(page).elementHandle()
  const p3 = page.locator('[data-id=p3]')
  await p3.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('批注')
  await page.keyboard.press('Shift+ArrowLeft')
  await save(page)
  const snapshot = async () => (await page.request.get('/api/docs/sample')).json()
  const before = await snapshot()
  for (const name of ['聚焦我', '聚焦 AI', '只看 AI', '只看我', '对照']) {
    await switchMode(page, name)
    await expect(modeButton(page)).toHaveText(name)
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

test('组合输入延后切换，带润色的段末回车和退格合并只修改人工段落', async ({ page }) => {
  const first = page.locator('[data-id=p1]')
  await first.click()
  await page.keyboard.press('End')
  await body(page).dispatchEvent('compositionstart')
  await switchMode(page, '聚焦我')
  await expect(modeButton(page)).toHaveText('对照')
  await body(page).dispatchEvent('compositionend')
  await expect(modeButton(page)).toHaveText('聚焦我')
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

test('跨段局部复制排除内联润色和虚化原文', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  for (const mode of ['对照', '聚焦我', '聚焦 AI']) {
    if (mode !== '对照') await switchMode(page, mode)
    await page.evaluate(() => navigator.clipboard.writeText('未复制'))
    await modeButton(page).focus()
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
    if (mode === '聚焦 AI') {
      expect(copied).toEqual(['未复制'])
      continue
    }
    expect(copied).toHaveLength(2)
    for (const text of copied) {
      expect(text).not.toContain('已知广义力')
      expect(text).toContain('同一张纸')
      expect(text).toContain('知道了广义力，能反推')
    }
  }
})

test('合并删除源 ID 时待重新关联，撤销后重新显示原润色', async ({ page }) => {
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

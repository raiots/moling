import { expect } from '@playwright/test'
import { test, body, openPage, save } from './helpers'
import { capture, modeButton, openSample, switchMode } from './reviewHelpers'

test.beforeEach(async ({ page }) => openSample(page))

test('两种聚焦支持 Alt、组合键、失焦与淡化，点击原稿恢复编辑并定位', async ({ page }) => {
  const first = page.locator('[data-id=p1]')
  const ai = page.locator('[data-group-id=g1]')
  const keys = page.keyboard
  for (const mode of ['聚焦我', '聚焦 AI']) {
    await switchMode(page, mode)
    const hidden = mode === '聚焦我' ? ai : first
    const clear = mode === '聚焦我' ? first : ai
    await expect(hidden).toHaveCSS('filter', 'blur(3px)')
    await expect(hidden).toHaveAttribute('aria-hidden', 'true')
    await expect(clear).toHaveCSS('filter', 'none')
    await keys.down('Alt')
    await expect(hidden).toHaveCSS('filter', 'none')
    await keys.press('x')
    await expect(hidden).toHaveCSS('filter', 'blur(3px)')
    await keys.up('Alt')
    await keys.down('Alt')
    await expect(hidden).toHaveCSS('filter', 'none')
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(hidden).toHaveCSS('filter', 'blur(3px)')
    await keys.up('Alt')
    await keys.down('Alt')
    await expect(hidden).toHaveCSS('filter', 'none')
    await keys.up('Alt')
    await expect(hidden).toHaveCSS('filter', 'blur(3px)')
  }
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('radio', { name: '淡化' }).check()
  await openPage(page, 'sample')
  await expect(first).toHaveCSS('opacity', '0.24')
  await expect(first).toHaveCSS('filter', 'none')
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('radio', { name: '虚化' }).check()
  await openPage(page, 'sample')
  const third = page.locator('[data-id=p3]')
  await third.click({ position: { x: 2, y: 14 } })
  await expect(modeButton(page)).toHaveText('对照')
  await expect(body(page)).toBeFocused()
  await keys.insertText('定位')
  await expect(third).toHaveText(/^定位/)
})

test('三种宽度下的对照与聚焦，按住、移出和取消，减少动态效果时淡化', async ({ page }) => {
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 840 })
    await page.emulateMedia({ colorScheme: width === 768 ? 'dark' : 'light' })
    if (width === 1440) {
      await switchMode(page, '只看我')
      await capture(page, 'writing-1440')
    }
    await switchMode(page, '对照')
    await expect(page.getByText(/非实时模型输出/)).toBeVisible()
    await capture(page, width === 768 ? 'dark-compare-768' : 'compare-' + width)
    await switchMode(page, '聚焦我')
    await capture(page, 'focus-' + width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width === 1440) continue
    const hold = page.getByRole('button', { name: '按住对照' })
    const ai = page.locator('[data-group-id=g1]')
    await hold.hover()
    await page.mouse.down()
    await expect(ai).toHaveCSS('filter', 'none')
    await page.mouse.move(20, 200)
    await expect(ai).toHaveCSS('filter', 'blur(3px)')
    await page.mouse.up()
    await hold.dispatchEvent('pointerdown')
    await expect(ai).toHaveCSS('filter', 'none')
    await hold.dispatchEvent('pointercancel')
    await expect(ai).toHaveCSS('filter', 'blur(3px)')
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('[data-group-id=g1]')).toHaveCSS('opacity', '0.24')
  await expect(page.locator('[data-group-id=g1]')).toHaveCSS('transition-duration', /^0s(, 0s)*$/)
})

test('长文跨视图保留可见光标段落及相对页顶的偏移', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 550 })
  const middle = page.locator('[data-id=p2]')
  await middle.click()
  await page.keyboard.insertText('长文示例'.repeat(220))
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('后续内容'.repeat(200))
  await save(page)
  const third = page.locator('[data-id=p3]')
  await third.evaluate(node => node.scrollIntoView({ block: 'center' }))
  await third.click({ position: { x: 3, y: 16 } })
  const top = async () => (await third.boundingBox())!.y
  const before = await top()
  for (const name of ['只看我', '聚焦我', '聚焦 AI', '对照', '只看 AI', '对照']) {
    await switchMode(page, name)
    if (name !== '只看 AI') await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2)
  }
  for (const name of ['只看我', '对照', '只看 AI', '聚焦我']) {
    await switchMode(page, name)
    await page.locator('main').evaluate(node => Promise.allSettled(node.getAnimations({ subtree: true }).map(a => a.finished)))
    if (name !== '只看 AI') expect(Math.abs(await top() - before)).toBeLessThan(2)
  }
})

test.describe('触屏按住对照', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } })

  test('按下、移出与抬起后恢复聚焦，输入法组合时忽略透视', async ({ page }) => {
    await switchMode(page, '聚焦我')
    const ai = page.locator('[data-group-id=g1]')
    await body(page).dispatchEvent('compositionstart')
    await page.keyboard.down('Alt')
    await expect(ai).toHaveCSS('filter', 'blur(3px)')
    await page.keyboard.up('Alt')
    await body(page).dispatchEvent('compositionend')
    const client = await page.context().newCDPSession(page)
    const hold = (await page.getByRole('button', { name: '按住对照' }).boundingBox())!
    const x = hold.x + hold.width / 2
    const y = hold.y + hold.height / 2
    for (const move of [false, true]) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await expect(ai).toHaveCSS('filter', 'none')
      if (move) {
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 150 }] })
        await expect(ai).toHaveCSS('filter', 'blur(3px)')
      }
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(ai).toHaveCSS('filter', 'blur(3px)')
    }
  })
})

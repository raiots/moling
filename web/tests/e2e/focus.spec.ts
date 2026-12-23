import { expect } from '@playwright/test'
import { test, body, openPage, save } from './helpers'
import { capture, currentMode, modeSwitch, openSample, switchMode } from './reviewHelpers'

test.beforeEach(async ({ page }) => openSample(page))

test('Label all three modes, cycle keyboard focus, and defer selection until composition ends', async ({ page }) => {
  const radios = modeSwitch(page).getByRole('radio')
  await expect(radios).toHaveCount(3)
  for (const [i, name] of ['只看我', '对照', '只看 AI'].entries()) {
    await expect(radios.nth(i)).toHaveAccessibleName(name)
    await expect(radios.nth(i)).toHaveAttribute('title', name)
    await expect(radios.nth(i).locator('svg')).toBeVisible()
  }
  await currentMode(page).focus()
  for (const [key, name] of [
    ['ArrowLeft', '只看我'], ['ArrowRight', '对照'], ['End', '只看 AI'],
    ['Home', '只看我'], ['ArrowLeft', '只看 AI'], ['ArrowRight', '只看我'],
  ] as const) {
    await page.keyboard.press(key)
    await expect(currentMode(page)).toHaveAccessibleName(name)
    await expect(currentMode(page)).toBeFocused()
    await expect(modeSwitch(page).locator('[tabindex="0"]')).toHaveCount(1)
  }
  await body(page).dispatchEvent('compositionstart')
  await page.keyboard.press('ArrowRight')
  await expect(currentMode(page)).toHaveAccessibleName('只看我')
  await body(page).dispatchEvent('compositionend')
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await expect(currentMode(page)).toBeFocused()
})

test('Migrate legacy focus preferences to comparison per document even without AI revisions', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('readingMode:sample', 'focus-ai')
    localStorage.setItem('readingMode:draft', 'focus-human')
  })
  await page.reload()
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await expect(page.locator('[data-ai-widget]')).toHaveCount(2)
  await openPage(page, 'draft')
  await expect(page.getByLabel('文稿路径')).toHaveText('空白稿')
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await expect(body(page)).toBeEditable()
  await expect.poll(() => page.evaluate(() => ['sample', 'draft'].map(id => localStorage.getItem('readingMode:' + id))))
    .toEqual(['compare', 'compare'])
})

test('Preview dragging in both directions, snap on release, and clamp to track endpoints', async ({ page }) => {
  const track = modeSwitch(page)
  const thumb = track.locator(':scope > [aria-hidden=true]')
  const middle = (await currentMode(page).boundingBox())!
  const x = middle.x + middle.width / 2
  const y = middle.y + middle.height / 2
  const at = (step: number) => page.mouse.move(x + step * middle.width, y, { steps: 4 })
  const offset = async () => ((await thumb.boundingBox())!.x - middle.x) / middle.width
  await at(0)
  await page.mouse.down()
  await at(0.68)
  expect(await offset()).toBeCloseTo(0.68, 1)
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await page.mouse.up()
  await expect(currentMode(page)).toHaveAccessibleName('只看 AI')
  await expect.poll(offset).toBeCloseTo(1)
  await at(1)
  await page.mouse.down()
  await at(-0.23)
  await page.mouse.up()
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  await expect.poll(offset).toBeCloseTo(0)
  await at(0)
  await page.mouse.down()
  await at(-3)
  expect(await offset()).toBeCloseTo(-1)
  await page.mouse.up()
  await expect(currentMode(page)).toHaveAccessibleName('只看我')
  await expect(body(page)).toBeFocused()
})

test.describe('Touch gestures on the mode switch', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } })

  test('Restore the mode on cancellation, switch on release, and select directly on tap', async ({ page }) => {
    const client = await page.context().newCDPSession(page)
    const box = (await currentMode(page).boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    for (const type of ['touchCancel', 'touchEnd'] as const) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - box.width, y }] })
      await expect(currentMode(page)).toHaveAccessibleName('对照')
      await client.send('Input.dispatchTouchEvent', { type, touchPoints: [] })
      await expect(currentMode(page)).toHaveAccessibleName(type === 'touchCancel' ? '对照' : '只看我')
    }
    await modeSwitch(page).getByRole('radio', { name: '只看 AI' }).tap()
    await expect(currentMode(page)).toHaveAccessibleName('只看 AI')
  })
})

test('Capture modes and themes with the full toolbar visible on phones, tablets, and desktops', async ({ page }) => {
  const track = modeSwitch(page)
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 840 })
    await page.emulateMedia({ colorScheme: width === 768 ? 'dark' : 'light' })
    await expect(track).toBeInViewport({ ratio: 1 })
    const box = (await track.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(96)
    expect(box.width).toBeLessThanOrEqual(108)
    expect(box.height).toBeGreaterThanOrEqual(30)
    expect(box.height).toBeLessThanOrEqual(32)
    if (width === 1440) {
      await switchMode(page, '只看我')
      await expect(page.locator('[data-ai-widget]')).toHaveCount(0)
      await capture(page, 'writing-1440')
      await capture(page, 'switch-human-light-1440')
      await switchMode(page, '只看 AI')
      await capture(page, 'switch-ai-light-1440')
      await switchMode(page, '对照')
    }
    await expect(page.getByText(/非实时模型输出/)).toBeVisible()
    await capture(page, width === 768 ? 'dark-compare-768' : 'compare-' + width)
    if (width === 1440) {
      await capture(page, 'switch-compare-light-1440')
      await page.emulateMedia({ colorScheme: 'dark' })
      await capture(page, 'switch-compare-dark-1440')
    }
    if (width === 375) await capture(page, 'switch-compare-375')
  }
})

test('Preserve the caret paragraph and its viewport offset across long document views', async ({ page }) => {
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
  for (const name of ['只看我', '对照', '只看 AI', '对照']) {
    await switchMode(page, name)
    if (name !== '只看 AI') await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2)
  }
  for (const name of ['只看我', '对照', '只看 AI', '只看我']) {
    await switchMode(page, name)
    await page.locator('main').evaluate(node => Promise.allSettled(node.getAnimations({ subtree: true }).map(a => a.finished)))
    if (name !== '只看 AI') expect(Math.abs(await top() - before)).toBeLessThan(2)
  }
})

import { expect } from '@playwright/test'
import { test } from './helpers'
import { modeSwitch, openSample, switchMode } from './reviewHelpers'

test('Align the draft and AI revision, move the draft gradually during transitions, and clear decorations on exit', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 840 })
  await openSample(page)
  const thumb = modeSwitch(page).locator(':scope > [aria-hidden=true]')
  await expect(thumb).toHaveCSS('transition-duration', '0.22s')
  await expect(thumb).toHaveCSS('transition-timing-function', 'cubic-bezier(0.22, 1, 0.36, 1)')
  const ai = page.locator('[data-ai-widget=true][data-group-id=g1]')
  await expect(ai).toHaveAttribute('aria-label', 'AI 润色')
  await expect(ai).toHaveAttribute('data-output-id', 'a1')
  await expect(ai).toHaveAttribute('data-source-id', 'p1')
  const group = await ai.evaluate(node => {
    const paragraph = node.previousElementSibling!
    const text = node.firstElementChild!.firstElementChild!
    const style = (element: Element) => {
      const css = getComputedStyle(element)
      return [element.getBoundingClientRect().left, css.fontSize, css.fontFamily, css.lineHeight]
    }
    return { paragraph: style(paragraph), text: style(text) }
  })
  expect(group.text).toEqual(group.paragraph)
  expect(group.text[1]).toBe('18px')
  await expect(ai).toHaveCSS('border-left-width', '0px')
  await expect(ai).toHaveCSS('padding-left', '0px')
  await expect(ai).toHaveCSS('opacity', '0.68')
  await expect(page.locator('[data-id=p1]')).toHaveCSS('opacity', '1')
  const y = async () => (await page.locator('[data-id=p2]').boundingBox())!.y
  await page.locator('article').evaluate(node => Promise.allSettled(node.getAnimations({ subtree: true }).map(a => a.finished)))
  const start = await y()
  await switchMode(page, '只看我')
  expect(await ai.evaluate(node => [node.hasAttribute('inert'), node.getAttribute('aria-hidden')])).toEqual([true, 'true'])
  await expect(ai).toHaveCount(0)
  const end = await y()
  expect(start - end).toBeGreaterThan(60)
  await switchMode(page, '对照')
  await ai.evaluate(async node => {
    const animation = node.getAnimations().find(a => (a as CSSTransition).transitionProperty === 'grid-template-rows')!
    await animation.ready
    await new Promise(requestAnimationFrame)
  })
  const during = await y()
  expect(during).toBeGreaterThan(end)
  expect(during).toBeLessThan(start)
  await expect.poll(y).toBe(start)
  await switchMode(page, '只看 AI')
  await expect(page.locator('section [data-group-id=g1]')).toHaveCSS('opacity', '1')
  await expect(page.locator('section')).toHaveCSS('animation-duration', '0.24s')
  await switchMode(page, '对照')
  await expect(page.locator('article')).toHaveCSS('animation-duration', '0.24s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await switchMode(page, '只看我')
  await expect(thumb).toHaveCSS('transition-duration', '0s')
  expect(await page.locator('[data-ai-widget]').count()).toBe(0)
  await switchMode(page, '对照')
  expect(await ai.evaluate(node => node.getAnimations().length)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

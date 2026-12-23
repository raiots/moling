import { expect, type Page } from '@playwright/test'
import { menu, title } from './helpers'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

export const modeButton = (page: Page) => page.getByRole('button', { name: /^阅读模式/ })

export async function switchMode(page: Page, name: string) {
  await modeButton(page).click()
  await page.getByRole('menuitemradio', { name: new RegExp('^' + name) }).click()
}

export async function openSample(page: Page) {
  await page.goto('/')
  await expect(modeButton(page)).toHaveText('只看我')
  await menu(page, '润色示例')
  await expect(title(page)).toHaveValue(sample.title)
  await expect(modeButton(page)).toHaveText('对照')
}

export async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '../bin/04-verify/' + name + '.png', animations: 'disabled' })
}

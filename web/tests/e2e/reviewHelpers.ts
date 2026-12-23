import { mkdir, writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { openPage, title } from './helpers'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

export const modeButton = (page: Page) => page.getByRole('button', { name: /^阅读模式/ })

export async function switchMode(page: Page, name: string) {
  await modeButton(page).click()
  await page.getByRole('menuitemradio', { name: new RegExp('^' + name) }).click()
}

export async function openSample(page: Page) {
  await page.goto('/')
  await expect(modeButton(page)).toHaveText('只看我')
  await openPage(page, 'sample')
  await expect(title(page)).toHaveValue(sample.title)
  await expect(modeButton(page)).toHaveText('对照')
}

export async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const folder = name.startsWith('math-') ? '05-review' : '04-verify'
  const png = await page.screenshot({ path: '../bin/' + folder + '/' + name + '.png', animations: 'disabled' })
  if (['compare-1440', 'dark-compare-768', 'focus-375', 'focus-ai-1440', 'ai-only-1440', 'stale-compare-375'].includes(name)) {
    await mkdir('../bin/05-review', { recursive: true })
    await writeFile('../bin/05-review/' + name + '.png', png)
  }
}

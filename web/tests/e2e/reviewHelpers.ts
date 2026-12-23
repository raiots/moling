import { mkdir, writeFile } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { openPage, title } from './helpers'
import sample from '../../../fixtures/sample.json' with { type: 'json' }

export const modeSwitch = (page: Page) => page.getByRole('radiogroup', { name: '阅读模式' })
export const currentMode = (page: Page) => modeSwitch(page).getByRole('radio', { checked: true })

export async function switchMode(page: Page, name: string) {
  await modeSwitch(page).getByRole('radio', { name, exact: true }).click()
}

export async function openSample(page: Page) {
  await page.goto('/')
  await expect(currentMode(page)).toHaveAccessibleName('只看我')
  await openPage(page, 'sample')
  await expect(title(page)).toHaveValue(sample.title)
  await expect(currentMode(page)).toHaveAccessibleName('对照')
}

export async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const folder = /^(switch-|settings-clean-)/.test(name) ? '13-mode-switch'
    : name.startsWith('math-') ? '05-review' : '04-verify'
  await page.mouse.move(1, 1)
  const png = await page.screenshot({ path: '../bin/' + folder + '/' + name + '.png', animations: 'disabled' })
  if (['compare-1440', 'dark-compare-768', 'ai-only-1440', 'stale-compare-375'].includes(name)) {
    await mkdir('../bin/05-review', { recursive: true })
    await writeFile('../bin/05-review/' + name + '.png', png)
  }
}

import { expect, test as base, type Page } from '@playwright/test'
import { serverURL, withServer } from './testServer'

export const test = base.extend({
  baseURL: serverURL,
  page: async ({ page, request }, runTest, info) => {
    await withServer(request, info.outputPath('library'), async () => {
      await page.setViewportSize({ width: 1440, height: 840 })
      await page.goto('/')
      await expect(page.getByRole('dialog', { name: '文稿目录' })).toBeVisible()
      await runTest(page)
    })
  },
})

export const tree = (page: Page) => page.getByRole('navigation', { name: '文稿', exact: true })
export const row = (page: Page, id: string) => tree(page).locator('[data-page="' + id + '"]')
export const path = (page: Page) => page.getByLabel('文稿路径')
export const proposal = '正则化载荷反演的常见约束'
export const viewButton = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '视图' }).getByRole('button', { name, exact: true })
export async function previewProposal(page: Page) {
  await viewButton(page, '审稿箱').click()
  await page.getByRole('heading', { name: proposal }).click()
  await expect(path(page)).toHaveText('审稿箱 / ' + proposal)
}

export async function captureDelight(page: Page, name: string) {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: '../bin/12-delight/' + name + '.png', animations: 'disabled' })
}

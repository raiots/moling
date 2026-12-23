import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, test as base, type Page } from '@playwright/test'

export const test = base.extend({
  baseURL: 'http://127.0.0.1:18174',
  page: async ({ page, request }, runTest, info) => {
    const server = spawn('./bin/kb', [], {
      cwd: '..', env: { ...process.env, KB_DATA_DIR: info.outputPath('library'), KB_ADDR: '127.0.0.1:18174' },
    })
    try {
      await once(server.stderr, 'data')
      await expect.poll(async () => (await request.get('/healthz')).ok()).toBe(true)
      await page.setViewportSize({ width: 1440, height: 840 })
      await page.goto('/')
      await expect(page.getByRole('dialog', { name: '文稿目录' })).toBeVisible()
      await runTest(page)
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit')
        server.kill()
        await exited
      }
    }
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

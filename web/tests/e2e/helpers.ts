import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { humanFields } from '../../src/domain/document'
import draft from '../../../fixtures/draft.json' with { type: 'json' }

export const test = base.extend({
  page: async ({ request, page }, runTest) => {
    const doc = await request.get('/api/docs/draft')
    const result = await request.put('/api/docs/draft/human', {
      headers: { 'If-Match': doc.headers().etag! }, data: humanFields(draft),
    })
    expect(result.ok()).toBe(true)
    await runTest(page)
  },
})

export const body = (page: Page) => page.getByRole('textbox', { name: '正文' })
export const title = (page: Page) => page.getByRole('textbox', { name: '标题' })

export async function menu(page: Page, name: string) {
  await page.getByRole('button', { name: '更多操作' }).click()
  await page.getByRole('menu').getByText(name, { exact: false }).click()
}

export async function downloadText(page: Page, action: () => Promise<void>) {
  const file = page.waitForEvent('download')
  await action()
  const download = await file
  expect(download.suggestedFilename()).toMatch(/\.md$/)
  return readFile(await download.path(), 'utf8')
}

export async function save(page: Page) {
  await page.keyboard.press('Control+s')
  await expect(page.getByRole('status')).toHaveText('已保存')
}

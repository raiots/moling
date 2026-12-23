import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { humanFields } from '../../src/domain/document'
import sample from '../../../fixtures/sample.json' with { type: 'json' }
import draft from '../../../fixtures/draft.json' with { type: 'json' }

export const test = base.extend({
  page: async ({ request, page }, runTest) => {
    for (const snapshot of [draft, sample]) {
      const url = '/api/docs/' + snapshot.docId
      const doc = await request.get(url)
      const result = await request.put(url + '/human', {
        headers: { 'If-Match': doc.headers().etag! }, data: humanFields(snapshot),
      })
      expect(result.ok()).toBe(true)
    }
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

export async function openPage(page: Page, id: string) {
  const toggle = page.getByRole('button', { name: '文稿目录' })
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
  await page.locator('[data-page="' + id + '"] a').click()
}

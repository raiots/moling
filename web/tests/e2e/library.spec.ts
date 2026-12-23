import { expect } from '@playwright/test'
import { test, title } from './helpers'

test('Show only active pages and restore a three-level tree on reload', async ({ page, request }) => {
  const docs = await (await request.get('/api/docs')).json()
  expect(docs.some((d: { kind: string }) => d.kind === 'memo')).toBe(true)
  expect(docs.some((d: { reviewStatus: string }) => d.reviewStatus === 'pending')).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('dialog', { name: '文稿目录' })).toBeVisible()
  const directory = page.getByRole('dialog', { name: '文稿目录' })
  await expect(directory.getByRole('navigation', { name: '视图' }).getByRole('button')).toHaveCount(3)
  await expect(directory.getByRole('link')).toHaveCount(4)
  await expect(directory.locator('[data-page="ai-inbox-1"]')).toHaveCount(0)
  await expect(directory.getByText('振型截断与病态性')).toBeVisible()
  await directory.getByText('测点布设记录').click()
  await expect(title(page)).toHaveValue('测点布设记录')
  await page.reload()
  await expect(title(page)).toHaveValue('测点布设记录')
})

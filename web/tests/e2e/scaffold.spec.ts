import { expect, test } from '@playwright/test'

test('生产构建连接本地服务，显示两份文稿', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', error => errors.push(error))
  const response = await page.goto('/')
  expect(response?.headers()['cache-control']).toBe('no-cache')
  await expect(page.getByRole('status')).toContainText('连接正常')
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText('未命名稿')).toBeVisible()
  await expect(page.getByText('机翼载荷反演笔记')).toBeVisible()
  await expect(page.getByText('固定润色样例')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('desktop.png') })
  await page.setViewportSize({ width: 375, height: 760 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: test.info().outputPath('mobile.png') })
  expect(errors).toEqual([])
})

test('长标题保存后刷新，窄屏可滚动且无横向溢出', async ({ page, request }) => {
  const draft = await request.get('/api/docs/draft')
  const response = await request.put('/api/docs/draft/human', {
    headers: { 'If-Match': draft.headers().etag! },
    data: {
      schemaVersion: 1, title: '沿机翼展向的分布载荷与局部截面受力'.repeat(80),
      humanDoc: { type: 'doc', content: [] }, humanMarkdown: '',
    },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/draft')
  await page.reload()
  await expect(page.getByText(/沿机翼展向/)).toBeVisible()
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 750 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.mouse.wheel(0, 800)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0)
  await page.mouse.wheel(0, -1000)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
})

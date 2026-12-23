import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, test as isolated } from '@playwright/test'
import { test, body, title, downloadText, save } from './helpers'
import { capture } from './reviewHelpers'

test('双标签页版本冲突保留本地输入，显式导出、强制保存与重新加载', async ({ page, context }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await tab.goto('/')
    await expect(body(tab)).toBeFocused()
  }
  await page.keyboard.insertText('服务端原稿')
  await save(page)
  await title(other).fill('本地标题')
  await other.keyboard.press('Enter')
  await expect(body(other)).toBeFocused()
  await other.keyboard.insertText('另一份稿')
  const conflict = other.waitForResponse(res => res.status() === 412)
  await other.keyboard.press('Control+s')
  await conflict
  await expect(other.getByRole('status')).toHaveText('版本冲突')
  await other.keyboard.insertText('，继续输入')
  await expect(title(other)).toHaveValue('本地标题')
  await expect(body(other)).toHaveText('另一份稿，继续输入')
  for (const width of [375, 768]) {
    await other.setViewportSize({ width, height: 840 })
    await expect(other.getByRole('alert')).toBeInViewport({ ratio: 1 })
    await capture(other, 'conflict-' + width)
  }
  const text = await downloadText(other, () => other.getByRole('button', { name: /导出本地稿/ }).click())
  expect(text).toBe('# 本地标题\n\n另一份稿，继续输入')
  await page.keyboard.insertText('再次修改')
  await save(page)
  await other.getByText('以本地稿强制保存').click()
  await expect(other.getByRole('status')).toHaveText('版本冲突')
  await other.getByText('以本地稿强制保存').click()
  await expect(other.getByRole('status')).toHaveText('已保存')
  await page.keyboard.insertText('待丢弃')
  await page.keyboard.press('Control+s')
  await page.getByText('加载服务端最新').click()
  await expect(title(page)).toHaveValue('本地标题')
  await expect(body(page)).toHaveText('另一份稿，继续输入')
  await expect(page.getByRole('status')).toHaveText('已保存')
})

isolated('真实 Go 进程停服时失败可重试，重启两次后恢复格式和 ID', async ({ page, request, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const url = 'http://127.0.0.1:18174'
  const data = info.outputPath('snapshots')
  async function start() {
    const server = spawn('./bin/kb', [], {
      cwd: '..', env: { ...process.env, KB_DATA_DIR: data, KB_ADDR: '127.0.0.1:18174' },
    })
    await once(server.stderr, 'data')
    return server
  }
  let processHandle = await start()
  async function stop() {
    if (processHandle.exitCode !== null || processHandle.signalCode !== null) return
    const exited = once(processHandle, 'exit')
    processHandle.kill()
    await exited
  }
  try {
    await expect.poll(async () => (await request.get(url + '/healthz')).ok()).toBe(true)
    await page.goto(url)
    await expect(body(page)).toBeFocused()
    const id = await body(page).locator('p').getAttribute('data-id')
    await stop()
    await page.keyboard.press('Control+i')
    await page.keyboard.insertText('重启恢复')
    await page.keyboard.press('Enter')
    await page.evaluate(() => navigator.clipboard.writeText('外部摘录'))
    await page.keyboard.press('Control+v')
    await page.keyboard.press('Enter')
    await page.keyboard.type('$x^2$')
    await page.keyboard.press('Enter')
    await page.keyboard.type('$$ ')
    await page.getByLabel('LaTeX 源码').fill('x^2 + y^2')
    await page.keyboard.press('Control+Enter')
    await page.keyboard.press('Control+s')
    await expect(page.getByRole('button', { name: /重试/ })).toBeVisible()
    await expect(body(page).locator('em')).toHaveText('重启恢复')
    processHandle = await start()
    await page.getByRole('button', { name: /重试/ }).click()
    await expect(page.getByRole('status')).toHaveText('已保存')
    await stop()
    processHandle = await start()
    await page.reload()
    await expect(body(page).locator('em')).toHaveText('重启恢复')
    await expect(body(page).locator('span[data-origin="external-paste"]')).toHaveText('外部摘录')
    await expect(body(page).locator('[data-math=inlineMath] .katex')).toBeVisible()
    await expect(body(page).locator('[data-math=blockMath] .katex')).toBeVisible()
    await expect(body(page).locator('p').first()).toHaveAttribute('data-id', id!)
  } finally {
    await stop()
  }
})

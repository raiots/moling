import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Snapshot } from '../../src/domain/document'
import sample from '../../../fixtures/sample.json' with { type: 'json' }
import { body, downloadText, menu, save, title } from './helpers'
import { currentMode, switchMode } from './reviewHelpers'
import { path, proposal, row, tree, viewButton } from './treeFixture'

const address = '127.0.0.1:18174'
const inline = String.raw`Q_i = \int_0^L f(y)\phi_i(y)\,dy`
const keyword = '翼展积分校核'
const excerpt = '校核表外部摘录'
const archivedTitle = '待归档的校核底稿'
const tag = '#发布演练'
const edited = '完成第二次复核 ' + tag

test.use({
  baseURL: 'http://' + address, viewport: { width: 1440, height: 840 },
  permissions: ['clipboard-read', 'clipboard-write'], colorScheme: 'light',
})

async function withServer<T>(page: Page, data: string, run: () => Promise<T>) {
  const server = spawn('./bin/kb', [], {
    cwd: '..',
    env: { ...process.env, KB_DATA_DIR: data, KB_ADDR: address, KB_WEB_DIST_DIR: 'web/dist', KB_FIXTURES_DIR: 'fixtures' },
  })
  try {
    await once(server, 'spawn')
    await expect.poll(async () => {
      const response = await page.request.get('/healthz', { timeout: 1000 }).catch(() => null)
      return response?.json()
    }).toMatchObject({ status: 'ok', mode: 'demo-local' })
    expect(server.exitCode).toBeNull()
    const result = await run()
    expect(server.exitCode).toBeNull()
    expect(server.signalCode).toBeNull()
    return result
  } finally {
    if (server.exitCode === null && server.signalCode === null && server.pid) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
  }
}

async function verifyBuild(page: Page) {
  const index = await page.request.get('/')
  await expect(index).toBeOK()
  expect(index.headers()['cache-control']).toBe('no-cache')
  expect(await index.text()).toBe(await readFile('dist/index.html', 'utf8'))
  const paths = await page.locator('script[src], link[rel=stylesheet], link[rel=modulepreload]')
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('src') ?? node.getAttribute('href')!))
  expect(paths.some(url => url.endsWith('.js'))).toBe(true)
  expect(paths.some(url => url.endsWith('.css'))).toBe(true)
  for (const url of paths) {
    expect(url).toMatch(/^\/assets\//)
    const asset = await page.request.get(url)
    await expect(asset).toBeOK()
    expect(asset.headers()['cache-control']).toContain('immutable')
    expect((await asset.body()).equals(await readFile('dist' + url)), url).toBe(true)
  }
}

async function snapshot(page: Page, id: string): Promise<Snapshot> {
  const response = await page.request.get('/api/docs/' + id)
  await expect(response).toBeOK()
  return response.json()
}

async function verifyTree(page: Page) {
  for (const [index, id] of ['sample', 'wing-modes', 'sensor-grid'].entries()) {
    await expect(row(page, id)).toHaveAttribute('data-depth', String(index + 1))
    await expect(row(page, id)).toBeInViewport()
  }
}

async function coldStart(page: Page) {
  await page.goto('/')
  await expect(body(page)).toBeFocused()
  await expect(body(page)).toHaveText('')
  await expect(path(page)).toHaveText('空白稿')
  await verifyBuild(page)
  const panel = page.getByRole('dialog', { name: '文稿目录' })
  await expect(panel.getByText('Moling')).toBeVisible()
  const bounds = (await panel.boundingBox())!
  expect(bounds.x + bounds.width).toBeLessThanOrEqual((await page.getByRole('main').boundingBox())!.x)
  await expect(page.locator('button[aria-label="文稿目录"], button[aria-label="关闭目录"]')).toHaveCount(1)
  await expect(panel.getByRole('button', { name: '文稿目录' }).locator('svg')).toBeVisible()
  for (const name of ['搜索', '随记', '审稿箱']) await expect(viewButton(page, name)).toBeInViewport()
  await expect(row(page, 'draft').locator('svg[data-open=false]')).toBeVisible()
  const book = row(page, 'sample').getByRole('button', { name: /收起|展开/ })
  await expect(book.locator('svg')).toHaveAttribute('data-open', 'true')
  await book.click()
  await expect(book.locator('svg')).toHaveAttribute('data-open', 'false')
  await expect(row(page, 'sensor-grid')).toHaveCount(0)
  await book.click()
  await verifyTree(page)
}

async function verifyDraft(page: Page) {
  const editor = body(page)
  await expect(editor).toContainText(keyword)
  await expect(editor.locator('[data-math=inlineMath] .katex annotation')).toHaveText(inline)
  await expect(editor.locator('[data-math=blockMath] .katex-display annotation')).toHaveText('x^2')
  await expect(editor.locator('[data-origin=external-paste]')).toHaveText(excerpt)
}

async function writeDraft(page: Page) {
  await body(page).focus()
  await page.keyboard.insertText(keyword + '，广义力为 ')
  await page.keyboard.type('$' + inline + '$')
  await page.keyboard.press('Enter')
  await page.keyboard.type('$$x^2$$')
  await page.evaluate(text => navigator.clipboard.writeText(text), excerpt)
  await page.keyboard.press('Control+v')
  await verifyDraft(page)
  await save(page)
}

async function reviewSample(page: Page) {
  await row(page, 'sample').getByRole('link').click()
  await expect(title(page)).toHaveValue(sample.title)
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  const outputs = sample.runs.flatMap(run => run.groups.flatMap(group => group.outputs.map(item => item.text)))
  for (const mode of ['只看我', '对照', '只看 AI']) {
    await switchMode(page, mode)
    await expect(currentMode(page)).toHaveAccessibleName(mode)
    if (mode === '只看 AI') {
      await expect(body(page)).toHaveCount(0)
      await expect(page.locator('section [data-output-id]')).toHaveText(outputs)
    } else {
      await expect(body(page)).toBeEditable()
      await expect(page.locator('[data-ai-widget]')).toHaveCount(mode === '对照' ? outputs.length : 0)
    }
    const markdown = await downloadText(page, () => menu(page, '导出 Markdown'))
    expect(markdown).toBe(sample.humanMarkdown)
    for (const text of outputs) expect(markdown).not.toContain(text)
  }
}

async function moveAndArchive(page: Page) {
  const parent = row(page, 'sample')
  await parent.hover()
  await parent.getByRole('button', { name: /新建子页/ }).click()
  await expect(title(page)).toHaveValue('')
  await title(page).fill(archivedTitle)
  await save(page)
  const child = tree(page).locator('[data-page]').filter({ hasText: archivedTitle })
  await expect(child).toHaveAttribute('data-depth', '2')
  const id = (await child.getAttribute('data-page'))!
  await child.dragTo(row(page, 'wing-modes'))
  await expect(row(page, id)).toHaveAttribute('data-depth', '3')
  expect((await snapshot(page, id)).parentId).toBe('wing-modes')
  await child.hover()
  await child.getByRole('button', { name: /页面菜单/ }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['归档页面'])
  await expect(page.getByText(/删除页面/)).toHaveCount(0)
  await page.getByRole('menuitem', { name: '归档页面' }).click()
  await expect(row(page, id)).toHaveCount(0)
  expect(await snapshot(page, id)).toMatchObject({ title: archivedTitle, reviewStatus: 'archived' })
  return id
}

async function editMemo(page: Page) {
  await viewButton(page, '随记').click()
  await verifyTree(page)
  const initial = '首次复核 ' + tag
  await page.getByRole('textbox', { name: '新随记' }).fill(initial)
  const created = page.waitForResponse(r => r.url().endsWith('/api/docs') && r.request().method() === 'POST')
  await page.getByRole('button', { name: '发布', exact: true }).click()
  const { docId, createdAt }: Snapshot = await (await created).json()
  expect(Date.parse(createdAt)).toBeGreaterThan(0)
  const entries = page.getByRole('main').getByRole('article')
  const entry = entries.filter({ hasText: tag })
  await expect(entry.locator('time')).toHaveAttribute('datetime', createdAt)
  await entry.locator('p').dblclick({ position: { x: 5, y: 12 } })
  const editor = page.getByRole('region', { name: '快速发布' }).getByRole('textbox', { name: '编辑随记' })
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue(initial)
  await editor.fill(edited)
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(entry.locator('p')).toHaveText(edited)
  expect(await snapshot(page, docId)).toMatchObject({ createdAt, kind: 'memo', humanMarkdown: edited })
  await expect(entries).toHaveCount(3)
  await entry.locator('p').getByRole('button', { name: tag }).click()
  await expect(entries).toHaveCount(1)
  await expect(entry).toContainText(edited)
  return { docId, createdAt }
}

async function searchAndApprove(page: Page) {
  await viewButton(page, '搜索').click()
  await verifyTree(page)
  const search = page.getByRole('searchbox')
  const hits = page.getByRole('region', { name: '全库搜索' }).getByRole('listitem')
  for (const [query, text] of [[keyword, '空白稿'], [tag, edited]] as const) {
    await search.fill(query)
    await expect(hits).toHaveCount(1)
    await expect(hits).toContainText(text)
  }
  for (const query of [proposal, archivedTitle]) {
    const result = page.waitForResponse(r => new URL(r.url()).searchParams.get('q') === query)
    await search.fill(query)
    expect(await (await result).json()).toEqual([])
    await expect(page.getByRole('status')).toHaveText('没有找到匹配的内容')
    await expect(hits).toHaveCount(0)
  }
  await viewButton(page, '审稿箱').click()
  await expect(row(page, 'ai-inbox-1')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: proposal })).toBeVisible()
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '2')
  await expect(row(page, 'ai-inbox-1').getByText(proposal)).toBeInViewport()
  await expect(page.getByText('当前没有待审文稿')).toBeVisible()
  expect(await snapshot(page, 'ai-inbox-1')).toMatchObject({ reviewStatus: 'approved', parentId: 'sample' })
}

test('发布演练 · 从空白稿到审批、生产服务重启和多尺寸恢复', async ({ page }) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.stack ?? error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const data = await mkdtemp(join(tmpdir(), 'moling-release-'))
  try {
    const { archived, memo, before } = await withServer(page, data, async () => {
      await test.step('冷启动与生产资源核对', () => coldStart(page))
      await test.step('写入公式与外部粘贴', () => writeDraft(page))
      await test.step('三档阅读与人工稿导出', () => reviewSample(page))
      const archived = await test.step('子页跨级移动与归档', () => moveAndArchive(page))
      const memo = await test.step('发布、原位编辑与标签筛选', () => editMemo(page))
      await test.step('检索隔离与审批入树', () => searchAndApprove(page))
      await page.getByRole('button', { name: '设置', exact: true }).click()
      await page.getByRole('radio', { name: '深色' }).check()
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
      const ids = ['draft', 'sample', 'wing-modes', 'sensor-grid', 'memo-1', 'memo-2', 'ai-inbox-1', archived, memo.docId]
      const before = await Promise.all(ids.map(id => snapshot(page, id)))
      return { archived, memo, before }
    })
    await test.step('重启、刷新并核对快照和布局', () => withServer(page, data, async () => {
      await page.reload()
      await verifyBuild(page)
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
      for (const doc of before) expect(await snapshot(page, doc.docId)).toEqual(doc)
      await verifyTree(page)
      await expect(row(page, archived)).toHaveCount(0)
      await expect(row(page, 'ai-inbox-1')).toHaveAttribute('data-depth', '2')
      await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱')
      await viewButton(page, '随记').click()
      const entry = page.getByRole('article').filter({ hasText: edited })
      await expect(entry.locator('time')).toHaveAttribute('datetime', memo.createdAt)
      await row(page, 'draft').getByRole('link').click()
      await verifyDraft(page)
      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 840 })
        await page.evaluate(() => document.fonts.ready)
        await expect(body(page)).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await page.screenshot({ path: '../bin/14-release/restored-' + width + '.png', animations: 'disabled' })
      }
    }))
  } finally {
    await rm(data, { recursive: true, force: true })
    expect(errors).toEqual([])
  }
})

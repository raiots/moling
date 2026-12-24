import { expect, type APIRequestContext, type Page } from '@playwright/test'
import { test, row, viewButton } from './treeFixture'
import { body, downloadText, menu, openPage, save } from './helpers'
import { capture, switchMode } from './reviewHelpers'
import { mergedMarkdown } from '../../src/domain/review'
import { humanMarkdown } from '../../src/domain/markdown'

async function agent(request: APIRequestContext) {
  const result = await request.post('/api/tokens', { data: { name: 'Workflow', scope: 'propose' } })
  expect(result.status()).toBe(201)
  return { Authorization: 'Bearer ' + (await result.json()).token }
}

async function inspect(page: Page, name: string) {
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await capture(page, 'workflow-' + name + '-' + colorScheme + '-' + width)
    }
  }
}

test('Merge live suggestions without replacing the unsaved editor, selection or human clipboard', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openPage(page, 'sample')
  const headers = await agent(request)
  const path = '/api/docs/sample'
  const { blocks } = await (await request.get(path + '/paragraphs')).json()
  const editor = await body(page).elementHandle()
  const second = page.locator('[data-id=p2]')
  await second.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('未保存的附注')
  await page.keyboard.press('Shift+ArrowLeft')
  await body(page).dispatchEvent('compositionstart')
  const result = await request.post(path + '/runs', { headers, data: { groups: [
    { sourceId: 'p2', expectedDigest: blocks[1].digest, action: 'delete', reason: '与上文重复' },
    { sourceId: 'p3', expectedDigest: blocks[2].digest, text: '保留这一问' },
  ] } })
  expect(result.status()).toBe(201)
  const deletion = page.locator('[data-id=p2] + [data-ai-widget]')
  await expect(deletion).toContainText('AI 建议删除此段')
  await expect(deletion).toContainText('与上文重复')
  await expect(deletion).toContainText('基于旧稿')
  await expect(deletion).toHaveAttribute('contenteditable', 'false')
  await expect(page.locator('[data-action=replace] ins').filter({ hasText: '保留这一问' })).toBeVisible()
  await deletion.getByRole('button', { name: '查看旧版' }).click()
  await expect(deletion).toContainText(blocks[1].text)
  await deletion.getByRole('button', { name: '收起旧版' }).click()
  await body(page).focus()
  await expect(page.getByRole('status')).toHaveText('未保存更改')
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('注')
  expect(await editor!.evaluate(el => el === document.querySelector('.ProseMirror'))).toBe(true)
  await body(page).dispatchEvent('compositionend')
  await save(page)
  await expect(second).toContainText('未保存的附注')
  await page.keyboard.press('ArrowRight')
  await inspect(page, 'compare')
  await body(page).focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  const markdown = await downloadText(page, () => menu(page, '导出人工 Markdown'))
  for (const text of [clipboard, markdown]) {
    expect(text).toContain('未保存的附注')
    expect(text).not.toMatch(/AI 建议删除此段|与上文重复|保留这一问/)
  }
  await switchMode(page, '融合')
  const ai = page.getByRole('region', { name: '融合' })
  await expect(ai).toContainText(/未保存的附注.*保留这一问/s)
  await expect(ai).not.toContainText('AI 建议删除此段')
  await inspect(page, 'ai-only')
  await expect(ai.locator('[data-source-id=p2]')).toHaveText(await second.textContent() ?? '')
  await switchMode(page, '只看我')
  await expect(page.getByText(/AI 建议删除此段/)).toHaveCount(0)
  await expect(second).toContainText('未保存的附注')
})

test('Show agent memos and AI attribution live on the timeline', async ({ page, request }) => {
  await viewButton(page, '随记').click()
  const headers = await agent(request)
  const result = await request.post('/api/docs', { headers, data: { kind: 'memo', markdown: '刚收到的随记' } })
  expect(result.status()).toBe(201)
  await expect(page.getByRole('article').filter({ hasText: '刚收到的随记' }).getByText('AI', { exact: true })).toBeVisible()
})

test('Review a batch live, approve the tree and revert without changing human authorship', async ({ page, request }) => {
  const headers = await agent(request)
  const batch = { title: '整理研究笔记', reason: '按研究主题归类', operations: [
    { op: 'create_doc', tempId: 'notes', title: '研究资料' },
    { op: 'move', docId: 'draft', parentTempId: 'notes' },
    { op: 'archive', docId: 'wing-modes' },
  ] }
  const result = await request.post('/api/changesets', { headers, data: batch })
  expect(result.status()).toBe(201)
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱2')
  await viewButton(page, '审稿箱').click()
  const entry = page.getByRole('article').filter({ hasText: batch.title })
  await expect(entry).toContainText(/移动.*空白稿.*研究资料/)
  await expect(entry).toContainText('按研究主题归类')
  await inspect(page, 'review')
  await entry.getByRole('button', { name: '整批批准' }).click()
  await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱1')
  await expect(row(page, 'draft')).toHaveAttribute('data-depth', '2')
  await expect(row(page, 'sensor-grid')).toHaveCount(0)
  expect((await (await request.get('/api/docs/draft')).json()).authorship).toBe('human')
  await expect(page.getByText('已处理记录')).toBeVisible()
  await entry.getByRole('button', { name: '一键回滚' }).click()
  await expect(row(page, 'draft')).toHaveAttribute('data-depth', '1')
  await expect(row(page, 'sensor-grid')).toHaveAttribute('data-depth', '3')
  await expect(entry).toContainText('已回滚')
  await request.post('/api/changesets', { headers, data: { ...batch, title: '再整理' } })
  await page.getByRole('button', { name: '整批批准' }).click()
  const doc = await request.get('/api/docs/draft')
  const patch = await request.patch('/api/docs/draft/blocks', { headers: { 'If-Match': doc.headers().etag! },
    data: { operations: [{ op: 'insert_after', markdown: '补充文字' }] } })
  expect(patch.ok()).toBe(true)
  await page.getByRole('button', { name: '一键回滚' }).click()
  await expect(page.getByText('「空白稿」已变更，无法回滚。')).toBeVisible()
})

test('Retain rich proposal blocks and append immutable continuations while pending', async ({ page, request }) => {
  const headers = await agent(request)
  const title = '公式与引用'
  const markdown = [
    '### 标题', '**粗体** *斜体* <u>下划线</u> `code` [链接](https://example.org "来源") $x_1$  \n换行',
    '> 引文', '- 条目一\n- 条目二', '2. 第二项', '~~~go\nx := 1\n~~~', '$$\nx^2\n$$', '结语',
  ].join('\n\n')
  const result = await request.post('/api/proposals', { headers, data: { title, markdown } })
  expect(result.status()).toBe(201)
  const proposal = await result.json()
  expect(humanMarkdown(proposal.title, proposal.humanDoc)).toBe(proposal.humanMarkdown)
  const path = '/api/docs/' + proposal.docId
  const { blocks } = await (await request.get(path + '/paragraphs')).json()
  expect(blocks).toEqual([])
  expect(proposal).toMatchObject({ title: '', aiTitle: title, humanMarkdown: '' })
  const exported = mergedMarkdown(proposal.aiTitle, proposal.humanDoc, proposal.runs, proposal.authorship)
  expect(exported).toContain('**粗体**')
  expect(exported).toContain('$x_1$')
  await viewButton(page, '审稿箱').click()
  await page.getByRole('heading', { name: title }).click()
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  await expect(body(page).locator('strong')).toHaveText('粗体')
  await expect(body(page).locator('[data-math=blockMath] annotation')).toHaveText('x^2')
  const response = await request.post(path + '/runs', { headers,
    data: { groups: [{ action: 'insert', text: '新增的段落' }] } })
  expect(response.status()).toBe(201)
  await expect(body(page)).toContainText('新增的段落')
  await expect(body(page)).toHaveAttribute('contenteditable', 'false')
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(body(page)).toBeEditable()
  await switchMode(page, '融合')
  const merged = page.getByRole('region', { name: '融合' })
  await expect(merged.locator('strong')).toHaveText('粗体')
  await expect(merged.locator('[data-math=blockMath] annotation')).toHaveText('x^2')
  await expect(merged).toContainText('新增的段落')
})

test('Keep the same suggestion in view when two runs reuse a group ID', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const path = '/api/docs/sample'
  const { blocks } = await (await request.get(path + '/paragraphs')).json()
  const result = await request.post(path + '/runs', { data: { runId: 'second', groups: [
    { id: 'g1', sourceId: 'p2', expectedDigest: blocks[1].digest, text: '新的润色段落。'.repeat(250) },
  ] } })
  expect(result.status()).toBe(201)
  await openPage(page, 'sample')
  const target = page.locator('[data-run-id="second"][data-group-id="g1"]:visible')
  await expect(target).toHaveAttribute('data-source-id', 'p2')
  await target.evaluate(node => node.scrollIntoView({ block: 'start' }))
  const top = () => target.evaluate(node => node.getBoundingClientRect().top)
  expect(Math.abs(await top())).toBeLessThan(2)
  await switchMode(page, '融合')
  await expect(target).toHaveAttribute('data-source-id', 'p2')
  await expect.poll(async () => Math.abs(await top())).toBeLessThan(2)
})

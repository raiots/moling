import { expect } from '@playwright/test'
import { path as breadcrumb, row, test } from './treeFixture'
import { body, downloadText, menu, title } from './helpers'
import { capture, currentMode, switchMode } from './reviewHelpers'

for (const legacy of [true, false]) {
  test('Keep ' + (legacy ? 'legacy' : 'new') + ' AI drafts outside the human editor through approval and reload', async ({ page, request }) => {
    const prose = legacy ? '可分别比较载荷幅值约束' : '从远处望去，山脊渐渐清晰。'
    const id = legacy ? 'ai-inbox-1' : (await (await request.post('/api/proposals', {
      data: { title: '行记', markdown: prose + '\n\n又过了一道溪。' },
    })).json()).docId
    const aiTitle = legacy ? '正则化载荷反演的常见约束' : '行记'
    expect(await (await request.get('/api/docs/' + id)).json()).toMatchObject({ title: '', aiTitle, humanMarkdown: '' })
    await page.goto('/?doc=' + id)
    await expect(title(page)).toHaveValue(aiTitle)
    await expect(currentMode(page)).toHaveAccessibleName('对照')
    await expect(page.locator('[data-action=insert]').first()).toContainText(prose)
    const appended = await request.post('/api/docs/' + id + '/runs', { data: {
      groups: [{ action: 'insert', text: '后续内容。' }],
    } })
    expect(appended.status()).toBe(201)
    await expect(body(page)).toContainText('后续内容。')
    await switchMode(page, '融合')
    await expect(page.getByRole('region', { name: '融合' }).getByRole('heading')).toHaveText(aiTitle)
    await expect(page.getByRole('region', { name: '融合' })).toContainText(prose)
    await switchMode(page, '只看我')
    await expect(title(page)).toHaveValue('')
    await expect(title(page)).toHaveAttribute('placeholder', '输入人工标题')
    await expect(title(page)).toBeEditable()
    await expect(breadcrumb(page)).toContainText(aiTitle)
    await expect(body(page)).toHaveText('')
    await expect(page.getByText(/目前仅含 AI/)).toBeVisible()
    expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe('')
    const exported = await downloadText(page, () => menu(page, '导出融合 Markdown'))
    expect(exported).toContain('# ' + aiTitle)
    expect(exported).toContain(prose)
    expect(exported).toContain('后续内容。')
    await capture(page, 'views-pure-' + (legacy ? 'legacy' : 'new'))
    if (!legacy) await title(page).fill('我的标题')
    await body(page).focus()
    await page.keyboard.insertText('我的文字。')
    await page.keyboard.press('Control+s')
    await expect(page.getByRole('status')).toHaveText('待确认')
    const stored = await (await request.get('/api/docs/' + id)).json()
    expect(stored).toMatchObject({ authorship: 'mixed', reviewStatus: 'pending' })
    const expected = legacy ? '我的文字。' : '# 我的标题\n\n我的文字。'
    expect(stored.humanMarkdown).toBe(expected)
    expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe(expected)
    expect(JSON.stringify(stored.humanDoc)).not.toContain(prose)
    expect(stored.runs[0].groups[0].outputs[0].text).toContain(prose)
    await expect(row(page, id)).toHaveCount(0)
    await page.getByRole('button', { name: '确认放入' }).click()
    await expect(row(page, id)).toHaveAttribute('data-authorship', 'mixed')
    await page.reload()
    await expect(body(page)).toHaveText('我的文字。')
    await expect(title(page)).toHaveValue(legacy ? '' : '我的标题')
    expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe(expected)
    await switchMode(page, '融合')
    const merged = page.getByRole('region', { name: '融合' })
    await expect(merged).toContainText('我的文字。')
    await expect(merged).toContainText(prose)
    await expect(merged).toContainText('后续内容。')
  })
}

test('Project a mixed draft across three views, clipboard, exports and both themes', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const title = '河岸手记'
  const human = ['清晨，河面升起白雾。', '岸上的芦苇随风摇动。', '这里重复记录了清晨的景色。', '远处传来一声汽笛。'] as const
  const ai = ['清晨，河面泛起薄雾。', '一艘小船从桥下缓缓驶出。', '水纹沿着两岸散开。'] as const
  const created = await request.post('/api/docs', { data: { kind: 'doc', title, markdown: human.join('\n\n') } })
  const { docId } = await created.json()
  const path = '/api/docs/' + docId
  const { blocks } = await (await request.get(path + '/paragraphs')).json()
  const run = await request.post(path + '/runs', { data: { groups: [
    { sourceId: blocks[0].id, expectedDigest: blocks[0].digest, action: 'replace', text: ai[0] },
    { sourceId: blocks[2].id, expectedDigest: blocks[2].digest, action: 'delete', reason: '与首段重复' },
    { action: 'insert', texts: ai.slice(1) },
  ] } })
  expect(run.status()).toBe(201)
  await page.goto('/?doc=' + docId)
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  const editor = body(page)
  await expect(editor.locator('del')).toHaveText(['升', '白'])
  await expect(editor.locator('ins')).toHaveText(['泛', '薄'])
  const strike = editor.locator(':scope > p').nth(2).locator('span')
  await expect(strike).toHaveText(human[2].slice(0, -1))
  await expect(strike).toHaveCSS('display', 'inline')
  await expect(strike).toHaveCSS('text-decoration-line', 'line-through')
  await expect(editor.locator('[data-action=insert]')).toHaveCount(2)
  await editor.focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+c')
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  expect(clip.split(/\n+/)).toEqual(human)
  await page.keyboard.press('ArrowLeft')
  expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe(['# ' + title, ...human].join('\n\n'))
  const combined = [ai[0], human[1], human[3], ...ai.slice(1)]
  expect(await downloadText(page, () => menu(page, '导出融合 Markdown'))).toBe(['# ' + title, ...combined].join('\n\n'))
  for (const [mode, name] of [['只看我', 'human'], ['对照', 'compare'], ['融合', 'merged']] as const) {
    await switchMode(page, mode)
    if (name === 'human') {
      await expect(editor.locator('[data-ai-widget]')).toHaveCount(0)
      await expect(editor.locator('p')).toHaveText([...human])
    }
    if (name === 'merged') await expect(page.getByRole('region', { name: '融合' }).locator('p')).toHaveText(combined)
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 940 })
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await capture(page, 'views-' + name + (colorScheme === 'dark' ? '-dark-' : '-') + width)
      }
    }
  }
})

test('Place anchored insertions around rich human blocks and restore stale suggestions on undo', async ({ page, request }) => {
  const markdown = '## 记录\n\n第一段\n\n第二段\n\n- **清单**\n\n$$\nx^2\n$$'
  const created = await request.post('/api/docs', { data: { kind: 'doc', title: '观测', markdown } })
  const { docId } = await created.json()
  const path = '/api/docs/' + docId
  const { blocks } = await (await request.get(path + '/paragraphs')).json()
  const submitted = await request.post(path + '/runs', { data: { groups: [
    { action: 'insert', position: 'before', anchorId: blocks[2].id, text: '段前' },
    { action: 'insert', position: 'after', anchorId: blocks[1].id, text: '段后' },
    { action: 'insert', position: 'after', anchorId: blocks[2].id, text: '<img src=x>' },
  ] } })
  expect(submitted.status()).toBe(201)
  await page.goto('/?doc=' + docId)
  const editor = body(page)
  await expect(editor.locator('[data-ai-widget]')).toContainText(['段后', '段前', '<img src=x>'])
  await expect(editor.locator('img')).toHaveCount(0)
  const merged = page.getByRole('region', { name: '融合' })
  await switchMode(page, '融合')
  await expect(merged.locator('h2')).toHaveText('记录')
  await expect(merged.locator('li strong')).toHaveText('清单')
  await expect(merged.locator('ul')).toHaveAttribute('data-block-index', '3')
  await expect(merged.locator('annotation')).toHaveText('x^2')
  await expect(merged.locator('p[data-merged-block]')).toHaveText(['第一段', '段后', '段前', '第二段', '<img src=x>'])
  await expect(merged.locator('img')).toHaveCount(0)
  await switchMode(page, '对照')
  await editor.locator(':scope > p').nth(1).click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('修改')
  await expect(editor.getByText('基于旧稿')).toHaveCount(2)
  await switchMode(page, '融合')
  await expect(merged.locator('p[data-merged-block]')).toHaveText(['第一段', '段后', '第二段修改'])
  await switchMode(page, '对照')
  await page.keyboard.press('Control+z')
  await expect(editor.getByText('基于旧稿')).toHaveCount(0)
  await expect(editor.locator(':scope > p')).toHaveText(['第一段', '第二段'])
})

test('Preserve heading, list, quote and code anchors across insertions and view switches', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const prose = Array.from({ length: 25 }, (_, i) => 'Paragraph ' + i)
  const markdown = [...prose, '## Heading', '- Item', '> Quote', '```\nCode\n```', ...prose].join('\n\n')
  const created = await request.post('/api/docs', { data: { kind: 'doc', title: 'Anchors', markdown } })
  const { docId } = await created.json()
  const url = '/api/docs/' + docId
  const { blocks } = await (await request.get(url + '/paragraphs')).json()
  const submitted = await request.post(url + '/runs', { data: { groups: [
    { action: 'insert', position: 'before', anchorId: blocks[0].id, texts: ['Before', 'Another'] },
    { action: 'delete', sourceId: blocks[1].id, expectedDigest: blocks[1].digest },
  ] } })
  expect(submitted.status()).toBe(201)
  await page.goto('/?doc=' + docId)
  await expect(currentMode(page)).toHaveAccessibleName('对照')
  for (const [i, tag] of ['h2', 'ul', 'blockquote', 'pre'].entries()) {
    const source = body(page).locator(':scope > ' + tag)
    const merged = page.locator(tag + '[data-block-index="' + (25 + i) + '"]')
    const align = (node: Element) => window.scrollBy(0, node.getBoundingClientRect().top - document.querySelector('header')!.getBoundingClientRect().bottom + 4)
    await source.evaluate(align)
    const top = (node: Element) => node.getBoundingClientRect().top
    const start = await source.evaluate(top)
    await switchMode(page, '融合')
    await expect(merged).toBeVisible()
    expect(Math.abs(await merged.evaluate(top) - start)).toBeLessThan(2)
    await page.evaluate(() => window.scrollBy(0, 6))
    const moved = await merged.evaluate(top)
    await switchMode(page, '对照')
    expect(Math.abs(await source.evaluate(top) - moved)).toBeLessThan(2)
  }
})

test('Save a human heading alone before approving a title-only proposal', async ({ page, request }) => {
  const created = await request.post('/api/proposals', { data: { title: '机器标题' } })
  const { docId } = await created.json()
  await page.goto('/?doc=' + docId)
  await expect(title(page)).toHaveValue('机器标题')
  await switchMode(page, '融合')
  await expect(page.getByRole('region', { name: '融合' }).getByRole('heading')).toHaveText('机器标题')
  await switchMode(page, '只看我')
  await expect(title(page)).toHaveValue('')
  expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe('')
  await title(page).fill('人工题目')
  await page.getByRole('button', { name: '确认放入' }).click()
  await expect(row(page, docId)).toHaveAttribute('data-authorship', 'mixed')
  await page.reload()
  await expect(title(page)).toHaveValue('人工题目')
  expect(await downloadText(page, () => menu(page, '导出人工 Markdown'))).toBe('# 人工题目')
})

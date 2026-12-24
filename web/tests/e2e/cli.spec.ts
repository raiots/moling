import { spawnSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { body, downloadText, menu, openPage, save } from './helpers'
import { serverURL } from './testServer'
import { row, test, viewButton } from './treeFixture'

test('Use a CLI agent alongside a dirty browser draft and review and revert its batch live', async ({ page }, info) => {
  const config = info.outputPath('cli', 'config.json')
  const conflicts: string[] = []
  page.on('response', response => {
    if (response.status() === 412) conflicts.push(response.url())
  })
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByLabel('令牌名称').fill('段落助手')
  await page.getByRole('radio', { name: /写入/ }).check()
  await page.getByRole('button', { name: '创建令牌' }).click()
  const token = await page.getByLabel('令牌明文').innerText()
  function cli(args: string[], input = '', code = 0) {
    const result = spawnSync('../bin/moling', [...args, '--json'], {
      input, timeout: 10000, encoding: 'utf8',
      env: { ...process.env, MOLING_CONFIG: config, MOLING_TOKEN: '', MOLING_PROFILE: '', MOLING_SERVER: '' },
    })
    expect(result.error).toBeUndefined()
    expect((result.stdout + result.stderr).includes(token)).toBe(false)
    expect(result.status, result.stderr).toBe(code)
    expect(code ? result.stdout : result.stderr).toBe('')
    return JSON.parse(code ? result.stderr : result.stdout)
  }
  try {
    cli(['auth', 'login', '--server', serverURL, '--token-stdin'], token + '\n')
    expect(cli(['auth', 'status'])).toMatchObject({ principalType: 'agent', scope: 'write', server: serverURL, serverVersion: 'dev', version: '1' })
    expect(cli(['get', 'draft', '--format', 'paragraphs']).blocks).toEqual([])
    cli(['polish', 'submit', 'draft', '--insert', '--text', '空白稿续写\n\n第二段'])
    expect(cli(['get', 'draft', '--format', 'merged']).mergedMarkdown).toBe('空白稿续写\n\n第二段')
    expect(cli(['get', 'draft', '--format', 'json']).humanMarkdown).toBe('')
    await openPage(page, 'sample')
    const editor = await body(page).elementHandle()
    const second = page.locator('[data-id=p2]')
    await second.click()
    await page.keyboard.press('End')
    await page.keyboard.insertText('未保存的推导')
    await body(page).dispatchEvent('compositionstart')
    await expect(page.getByRole('status')).toHaveText('未保存更改')
    const { blocks } = cli(['get', 'sample', '--format', 'paragraphs'])
    expect(blocks[1].text).not.toContain('未保存的推导')
    const suggest = (index: number) => ['polish', 'submit', 'sample', '--source', blocks[index].id, '--digest', blocks[index].digest]
    cli([...suggest(0), '--text', '根据已知广义力反演载荷。'])
    cli([...suggest(1), '--delete', '--reason', '省略重复推导'])
    await expect.poll(() => page.locator('[data-action=replace]').evaluateAll(items => items.map(item => {
      const content = item.cloneNode(true) as HTMLElement
      content.querySelectorAll('del').forEach(node => node.remove())
      return content.textContent
    }))).toContain('根据已知广义力反演载荷。')
    await expect(page.locator('[data-id=p2] + [data-ai-widget]')).toContainText(/AI 建议删除此段.*省略重复推导/s)
    await expect(second).toContainText('未保存的推导')
    await expect(page.getByRole('status')).toHaveText('未保存更改')
    expect(await editor!.evaluate(el => el === document.querySelector('.ProseMirror'))).toBe(true)
    await page.screenshot({ path: '../bin/04-verify/cli-live.png', animations: 'disabled' })
    await body(page).dispatchEvent('compositionend')
    await save(page)
    const exported = await downloadText(page, () => menu(page, '导出人工 Markdown'))
    expect(exported).toContain('未保存的推导')
    expect(exported).not.toMatch(/AI 建议删除此段|省略重复推导|根据已知广义力反演载荷/)
    await viewButton(page, '随记').click()
    cli(['memo', 'create', '--text', '待核对的载荷数据'])
    await expect(page.getByRole('article').filter({ hasText: '待核对的载荷数据' }).getByText('AI', { exact: true })).toBeVisible()
    await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱1')
    const batch = cli(['cr', 'create', '--title', '调整研究目录', '--file', '-'], JSON.stringify({ operations: [
      { op: 'create_doc', tempId: 'notes', title: '研究资料' },
      { op: 'move', docId: 'draft', parentTempId: 'notes' },
      { op: 'archive', docId: 'wing-modes' },
    ] }))
    await expect(viewButton(page, '审稿箱')).toHaveText('审稿箱2')
    await expect(row(page, 'draft')).toHaveAttribute('data-depth', '1')
    await viewButton(page, '审稿箱').click()
    const entry = page.getByRole('article').filter({ hasText: '调整研究目录' })
    await entry.getByRole('button', { name: '整批批准' }).click()
    await expect(row(page, 'draft')).toHaveAttribute('data-depth', '2')
    await expect(row(page, 'sensor-grid')).toHaveCount(0)
    expect(cli(['get', 'draft', '--format', 'json'])).toMatchObject({ authorship: 'human', parentId: batch.createdIds[0] })
    await entry.getByRole('button', { name: '一键回滚' }).click()
    await expect(entry).toContainText('已回滚')
    await expect(row(page, 'draft')).toHaveAttribute('data-depth', '1')
    await expect(row(page, 'sensor-grid')).toHaveAttribute('data-depth', '3')
    await expect(row(page, batch.createdIds[0])).toHaveCount(0)
    expect(cli(['get', 'draft', '--format', 'json'])).toMatchObject({ authorship: 'human', parentId: null })
    const read = () => cli(['get', 'sample', '--format', 'json'])
    const before = read()
    expect(cli(['block', 'replace', 'sample', '--block', blocks[0].id, '--digest', blocks[0].digest,
      '--text', '禁止改写', '--if-match', before.revision], '', 4)).toMatchObject({ exitCode: 4, status: 403 })
    expect(read()).toEqual(before)
    expect(conflicts).toEqual([])
  } finally {
    await rm(config, { force: true })
  }
})

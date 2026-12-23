import { test, expect } from '@playwright/test'
import { humanFields } from '../../src/domain/document'

test('Match Go validation to frontend Markdown and reject empty or altered values without changing the version', async ({ request }) => {
  const path = '/api/docs/draft'
  const headers = { 'If-Match': (await request.get(path)).headers().etag! }
  const link = { type: 'link', attrs: { href: '/a(b)', title: '标题 "一" \\' } }
  const bold = { type: 'bold' }
  const origin = { type: 'externalPaste' }
  const data = humanFields({ title: '## 题目 *一*', humanDoc: { type: 'doc', content: [
    { type: 'paragraph', attrs: { id: 'id' }, content: [
      { type: 'text', text: '1. 原文\n---\n==\n+ 列表\n<转义> \\ [正文] _~' },
      { type: 'text', text: '　链接', marks: [bold, link] },
      { type: 'text', text: '摘录', marks: [origin, bold, link] },
      { type: 'text', text: '结尾　', marks: [bold] },
      { type: 'hardBreak' },
      { type: 'text', text: '`示例`', marks: [{ type: 'code' }] },
    ] },
    { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'inlineMath', attrs: { latex: 'x^2' } }] }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'inlineMath', attrs: { latex: 'y' } }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [
      { type: 'paragraph', content: [{ type: 'inlineMath', attrs: { latex: 'z' } }] },
      { type: 'blockMath', attrs: { latex: 'x^2 + y^2 = z^2' } },
    ] }] },
    { type: 'codeBlock', attrs: { language: 'go`\r\n' }, content: [{ type: 'text', text: '```' }] },
  ] } })
  for (const humanMarkdown of ['', '篡改']) {
    const invalid = await request.put(path + '/human', { headers, data: { ...data, humanMarkdown } })
    expect(invalid.status()).toBe(400)
    expect((await request.get(path)).headers().etag).toBe(headers['If-Match'])
  }
  const saved = await request.put(path + '/human', { headers, data })
  expect(saved.status()).toBe(200)
  expect((await saved.json()).humanMarkdown).toBe(data.humanMarkdown)
})

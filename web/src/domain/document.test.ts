import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import { editableDoc, humanFields } from './document'
import { isSafeHref } from './links'
import { humanMarkdown } from './markdown'

test('保存与导出只从当前人工字段派生', () => {
  const fields = humanFields(sample)
  expect(Object.keys(fields)).toEqual(['schemaVersion', 'title', 'humanDoc', 'humanMarkdown'])
  expect(fields.humanMarkdown).toBe('# ' + sample.title + '\n\n' + sample.humanMarkdown)
  const normalized = editableDoc({ type: 'doc', content: [] }, 'first')
  expect(normalized.content?.[0]?.attrs?.id).toBe('first')
  expect(editableDoc(normalized, 'next')).toBe(normalized)
})

test('富文本导出保留格式和嵌套结构', () => {
  const text = (text: string, ...marks: string[]) => ({ type: 'text', text, marks: marks.map(type => ({ type })) })
  const p = { type: 'paragraph', content: [text('正文')] }
  const markdown = humanMarkdown('标题', { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [text('小节')] },
    { type: 'paragraph', content: [
      text('粗', 'bold'), text(' 和 '), text('斜', 'italic'), { type: 'hardBreak' },
      text('x`y', 'code'), text('旧', 'strike'), text('新', 'underline'),
      { type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: '/a', title: '题' } }] },
    ] },
    { type: 'blockquote', content: [p, p] },
    { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [
      p, { type: 'bulletList', content: [{ type: 'listItem', content: [p] }] },
    ] }] },
    { type: 'codeBlock', attrs: { language: 'js' }, content: [text('```')] },
    { type: 'horizontalRule' },
  ] })
  expect(markdown).toBe([
    '# 标题', '## 小节', '**粗** 和 *斜*  \n``x`y``~~旧~~<u>新</u>[链接](/a "题")',
    '> 正文\n> \n> 正文', '3. 正文\n   \n   - 正文', '````js\n```\n````', '---',
  ].join('\n\n'))
})

test('拒绝脚本、伪装协议和危险地址', () => {
  for (const href of ['https://example.com', 'mailto:a@example.org', 'tel:100', '/a', '../b', '#a', '?a:b']) {
    expect(isSafeHref(href), href).toBe(true)
  }
  for (const href of ['', ' JAVASCRIPT:x', 'java\nscript:x', 'vbscript:x', 'data:text/html,x', '//host',
    'javascript:alert(0)', 'blob:xxx', 'https://', 'https:\\host', 'file:///x']) {
    expect(isSafeHref(href), href).toBe(false)
  }
})

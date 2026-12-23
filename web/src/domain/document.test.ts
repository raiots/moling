import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import { directoryPages, editableDoc, humanFields, type Summary } from './document'
import { isSafeHref } from './links'
import { humanMarkdown } from './markdown'

test('derives saves and exports only from current human edits', () => {
  const fields = humanFields(sample)
  expect(Object.keys(fields)).toEqual(['schemaVersion', 'title', 'humanDoc', 'humanMarkdown'])
  expect(fields.humanMarkdown).toBe(sample.humanMarkdown)
  const normalized = editableDoc({ type: 'doc', content: [] }, 'first')
  expect(normalized.content?.[0]?.attrs?.id).toBe('first')
  expect(editableDoc(normalized, 'next')).toBe(normalized)
})

test('preserves formatting and nesting in rich text exports', () => {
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

test('rejects scripts, disguised schemes, and unsafe URLs', () => {
  for (const href of ['https://example.com', 'mailto:a@example.org', 'tel:100', '/a', '../b', '#a', '?a:b']) {
    expect(isSafeHref(href), href).toBe(true)
  }
  for (const href of ['', ' JAVASCRIPT:x', 'java\nscript:x', 'vbscript:x', 'data:text/html,x', '//host',
    'javascript:alert(0)', 'blob:xxx', 'https://', 'https:\\host', 'file:///x']) {
    expect(isSafeHref(href), href).toBe(false)
  }
})

test('traverses pages by parent and sort order, excluding memos, pending proposals, and archives', () => {
  const root = { ...sample, hasPolish: true, excerpt: '' } as Summary
  const child = { ...root, docId: 'child', parentId: root.docId, sortOrder: 0 }
  const leaf = { ...child, docId: 'leaf', parentId: child.docId }
  const pages = directoryPages([
    leaf, { ...root, docId: 'pending', reviewStatus: 'pending' },
    { ...child, docId: 'second', sortOrder: 1, reviewStatus: 'approved' },
    { ...root, docId: 'memo', kind: 'memo' }, { ...root, docId: 'old', reviewStatus: 'archived' },
    child, root,
  ])
  expect(pages.map(page => [page.docId, page.depth])).toEqual([
    ['sample', 1], ['child', 2], ['leaf', 3], ['second', 2],
  ])
})

import { expect, test } from 'vitest'
import memo from '../../../fixtures/memo-1.json'
import type { Summary } from './document'
import { canInlineEditMemo, collectTags, editMemo, memoText, extractInlineTags, filterTimeline, resolveCitations, type TimelineFilter } from './timeline'

const first = { ...memo, excerpt: memo.humanMarkdown, hasPolish: false } as Summary
const docs: Summary[] = [
  { ...first, docId: 'z', tags: ['B'], authorship: 'mixed', createdAt: '2026-12-21T08:00:00+08:00' },
  { ...first, docId: 'pending', kind: 'doc', reviewStatus: 'pending', tags: ['隐藏'] },
  { ...first, docId: 'archived', kind: 'doc', reviewStatus: 'archived', tags: ['归档'] },
  { ...first, docId: 'ai', kind: 'doc', reviewStatus: 'approved', authorship: 'ai', tags: ['A', 'B'],
    createdAt: '2026-12-21T00:00:00.000000001Z' },
  first,
]
const all: TimelineFilter = { kind: 'all', authorship: 'all', tag: null }
const ids = (filter: Partial<TimelineFilter>) => filterTimeline(docs, { ...all, ...filter }).map(d => d.docId)

test('sorts newest first at Go nanosecond precision with ID tie breaks across zones without mutating input', () => {
  expect(ids({})).toEqual(['ai', 'memo-1', 'z'])
  expect(docs[0]?.docId).toBe('z')
})

test('intersects type, source, and tag filters and hides pending and archived items and tags', () => {
  expect(ids({ kind: 'memo', authorship: 'mixed', tag: 'B' })).toEqual(['z'])
  expect(ids({ kind: 'doc', authorship: 'ai' })).toEqual(['ai'])
  expect(ids({ authorship: 'human' })).toEqual(['memo-1'])
  expect(ids({ kind: 'memo', tag: 'A' })).toEqual([])
  expect(collectTags(docs, 'doc')).toEqual(['A', 'B'])
  expect(collectTags(docs, 'all').sort()).toEqual(['A', 'B', '载荷反演'])
})

test('deduplicates manual and multiline inline tags while keeping Chinese, English, digits, and hyphens', () => {
  expect(extractInlineTags('记录#实验，#A-1 #实验\n#中文-2 #123 # -- #-')).toEqual(['实验', 'A-1', '中文-2', '123'])
  expect(extractInlineTags('#实验 #X', ['手动', '实验'])).toEqual(['手动', '实验', 'X'])
})

test('resolves valid memos in citation order and skips stale and duplicate IDs', () => {
  expect(resolveCitations(docs, ['memo-1', 'ai', 'missing', 'z', 'z', 'pending', 'archived'])).toEqual([first, docs[0]])
})

test('allows only plain paragraphs and unmarked hard breaks for inline editing', () => {
  const text = { type: 'text', text: '摘录' }
  const paragraph = { type: 'paragraph', content: [text, { type: 'hardBreak' }, text] }
  const doc = { type: 'doc', content: [paragraph, { type: 'paragraph' }] }
  expect(canInlineEditMemo(doc)).toBe(true)
  expect(canInlineEditMemo(paragraph)).toBe(false)
  for (const type of ['blockquote', 'bulletList', 'orderedList', 'codeBlock', 'heading', 'blockMath']) {
    expect(canInlineEditMemo({ ...doc, content: [paragraph, { type, content: [paragraph] }] })).toBe(false)
  }
  for (const node of [
    { type: 'inlineMath', attrs: { latex: 'x' } },
    { type: 'hardBreak', marks: [{ type: 'bold' }] },
    ...['externalPaste', 'bold', 'link'].map(type => ({ ...text, marks: [{ type }] })),
  ]) {
    const rich = { ...doc, content: [paragraph, { ...paragraph, content: [text, node] }] }
    expect(canInlineEditMemo(rich)).toBe(false)
    expect(() => editMemo(rich, '替换', 2, () => 'new')).toThrow('正文编辑器')
  }
})

test('preserves paragraph IDs and hard breaks when replacing multiple paragraphs in place', () => {
  const original = {
    type: 'doc', content: [
      { type: 'paragraph', attrs: { id: 'a' }, content: [{ type: 'text', text: '甲' }, { type: 'hardBreak' }, { type: 'text', text: '乙' }] },
      { type: 'paragraph', attrs: { id: 'b' }, content: [{ type: 'text', text: '丙' }] },
    ],
  }
  const value = '第一行\n第二行\n另一段'
  const updated = editMemo(original, value, value.length, () => 'new')
  expect(memoText(updated)).toBe(value)
  expect(updated.content!.map(p => p.attrs?.id)).toEqual(['a', 'b'])
  expect(updated.content![0]!.content![1]).toEqual({ type: 'hardBreak' })
  expect(memoText(original)).toBe('甲\n乙\n丙')
})

test('keeps duplicate paragraph IDs stable, assigns new IDs on split, and keeps the first ID on merge', () => {
  const nextId = () => 'new'
  const original = {
    type: 'doc', content: [
      { type: 'paragraph', attrs: { id: 'first' }, content: [{ type: 'text', text: '重复' }] },
      { type: 'paragraph', attrs: { id: 'last' }, content: [{ type: 'text', text: '重复' }] },
    ],
  }
  const updated = editMemo(original, '重复。\n重复', 3, nextId)
  expect(updated.content![0]!.attrs).toEqual(original.content[0]!.attrs)
  expect(updated.content![1]).toEqual(original.content[1])
  const split = editMemo(updated, '重复。\n重\n复', 6, nextId)
  expect(memoText(split)).toBe('重复。\n重\n复')
  expect(split.content!.map(node => node.attrs?.id)).toEqual(['first', 'last', 'new'])
  const merged = editMemo(split, '重复。\n重复', 5, nextId)
  expect(memoText(merged)).toBe('重复。\n重复')
  expect(merged.content!.map(node => node.attrs?.id)).toEqual(['first', 'last'])
})

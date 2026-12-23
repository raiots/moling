import { expect, test } from 'vitest'
import memo from '../../../fixtures/memo-1.json'
import type { Summary } from './document'
import { collectTags, extractInlineTags, filterTimeline, resolveCitations, type TimelineFilter } from './timeline'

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

test('创建时间倒序，保留 Go 纳秒精度，时区等值按 ID 排序，原数组不变', () => {
  expect(ids({})).toEqual(['ai', 'memo-1', 'z'])
  expect(docs[0]?.docId).toBe('z')
})

test('类型、来源、标签取交集，未确认及归档内容和标签均隔离', () => {
  expect(ids({ kind: 'memo', authorship: 'mixed', tag: 'B' })).toEqual(['z'])
  expect(ids({ kind: 'doc', authorship: 'ai' })).toEqual(['ai'])
  expect(ids({ authorship: 'human' })).toEqual(['memo-1'])
  expect(ids({ kind: 'memo', tag: 'A' })).toEqual([])
  expect(collectTags(docs, 'doc')).toEqual(['A', 'B'])
  expect(collectTags(docs, 'all').sort()).toEqual(['A', 'B', '载荷反演'])
})

test('去重手动标签与多行内联标签，保留中英文、数字与连字符', () => {
  expect(extractInlineTags('记录#实验，#A-1 #实验\n#中文-2 #123 # -- #-')).toEqual(['实验', 'A-1', '中文-2', '123'])
  expect(extractInlineTags('#实验 #X', ['手动', '实验'])).toEqual(['手动', '实验', 'X'])
})

test('仅解析有效随记，按引用顺序返回，过滤失效与重复 ID', () => {
  expect(resolveCitations(docs, ['memo-1', 'ai', 'missing', 'z', 'z', 'pending', 'archived'])).toEqual([first, docs[0]])
})

import { expect, test } from 'vitest'
import proposal from '../../../fixtures/ai-inbox-1.json'
import sample from '../../../fixtures/sample.json'
import modes from '../../../fixtures/wing-modes.json'
import { partitionAiDocs, proposedTargetLabel } from './aiReview'
import type { Summary } from './document'

const pending = { ...proposal, hasPolish: false, excerpt: '' } as Summary
const root = { ...sample, hasPolish: true, excerpt: '' } as Summary
const child = { ...modes, hasPolish: false, excerpt: '' } as Summary
const approved: Summary = { ...pending, docId: 'approved', reviewStatus: 'approved', parentId: root.docId }
const mixed: Summary = { ...child, docId: 'mixed', authorship: 'mixed' }

test('仅收录 AI 与协作稿，待确认和已入库互斥，排除人工稿和归档稿', () => {
  const docs: Summary[] = [
    root, child, approved, pending, mixed,
    { ...pending, docId: 'human', authorship: 'human' },
    { ...approved, docId: 'ignored', reviewStatus: 'archived' },
    { ...mixed, docId: 'archived', reviewStatus: 'archived' },
  ]
  expect(partitionAiDocs(docs)).toEqual({ pending: [pending], approved: [approved, mixed] })
  expect(partitionAiDocs([])).toEqual({ pending: [], approved: [] })
})

test('待确认按创建时间、已入库按更新时间倒序，原列表顺序不变', () => {
  const later = '2026-12-23T00:00:00Z'
  const newer = { ...pending, docId: 'newer', createdAt: later }
  const edited = { ...mixed, updatedAt: later }
  const docs = [pending, approved, newer, edited]
  expect(partitionAiDocs(docs)).toEqual({ pending: [newer, pending], approved: [edited, approved] })
  expect(docs).toEqual([pending, approved, newer, edited])
})

test('按实际时刻比较时区与纳秒，等时按稳定 ID 升序', () => {
  const same = { ...pending, docId: 'z', createdAt: '2026-12-22T08:00:00+08:00' }
  const newer = { ...pending, docId: 'n', createdAt: '2026-12-22T00:00:00.000000001Z' }
  const edited = { ...mixed, updatedAt: newer.createdAt }
  expect(partitionAiDocs([same, pending, newer, approved, edited])).toEqual({
    pending: [newer, pending, same], approved: [edited, approved],
  })
})

test('建议位置按当前层级展示简洁路径，使用目录的空标题规则', () => {
  const docs = [child, root, { ...root, docId: 'draft', title: '' }]
  expect(proposedTargetLabel(docs, null)).toBe('根目录')
  expect(proposedTargetLabel(docs, root.docId)).toBe(root.title)
  expect(proposedTargetLabel(docs, child.docId)).toBe(`${root.title} / ${child.title}`)
  expect(proposedTargetLabel(docs, 'draft')).toBe('空白稿')
})

test('缺失、超深、脱离目录及不可挂载的页面均提示改选', () => {
  const docs: Summary[] = [
    root, child, pending,
    { ...approved, docId: 'third', parentId: child.docId },
    { ...approved, docId: 'orphan', parentId: 'missing' },
    { ...root, docId: 'memo', kind: 'memo' },
    { ...pending, docId: 'archived', reviewStatus: 'archived' },
  ]
  for (const id of ['missing', 'third', 'orphan', pending.docId, 'memo', 'archived']) {
    expect(proposedTargetLabel(docs, id)).toBe('建议位置已变动，请改选')
  }
})

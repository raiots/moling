import { expect, test } from 'vitest'
import proposal from '../../../fixtures/ai-inbox-1.json'
import sample from '../../../fixtures/sample.json'
import modes from '../../../fixtures/wing-modes.json'
import { pendingProposals, proposedTargetLabel } from './aiReview'
import type { Summary } from './document'

const pending = { ...proposal, hasPolish: false, excerpt: '' } as Summary
const root = { ...sample, hasPolish: true, excerpt: '' } as Summary
const child = { ...modes, hasPolish: false, excerpt: '' } as Summary
const approved: Summary = { ...pending, docId: 'approved', reviewStatus: 'approved', parentId: root.docId }
const mixed: Summary = { ...child, docId: 'mixed', authorship: 'mixed' }

test('includes only pending proposals and excludes accepted, manual, and archived drafts', () => {
  const docs: Summary[] = [
    root, child, approved, pending, mixed,
    { ...pending, docId: 'human', authorship: 'human' },
    { ...approved, docId: 'ignored', reviewStatus: 'archived' },
    { ...mixed, docId: 'archived', reviewStatus: 'archived' },
  ]
  expect(pendingProposals(docs)).toEqual([pending])
  expect(pendingProposals([])).toEqual([])
})

test('sorts pending proposals newest first without mutating the input', () => {
  const later = '2026-12-23T00:00:00Z'
  const newer = { ...pending, docId: 'newer', createdAt: later }
  const edited = { ...mixed, updatedAt: later }
  const docs = [pending, approved, newer, edited]
  expect(pendingProposals(docs)).toEqual([newer, pending])
  expect(docs).toEqual([pending, approved, newer, edited])
})

test('compares timestamps across time zones at nanosecond precision and breaks ties by ID', () => {
  const same = { ...pending, docId: 'z', createdAt: '2026-12-22T08:00:00+08:00' }
  const newer = { ...pending, docId: 'n', createdAt: '2026-12-22T00:00:00.000000001Z' }
  const edited = { ...mixed, updatedAt: newer.createdAt }
  expect(pendingProposals([same, pending, newer, approved, edited])).toEqual([newer, pending, same])
})

test('shows concise suggested paths with catalog fallbacks for untitled pages', () => {
  const docs = [child, root, { ...root, docId: 'draft', title: '' }]
  expect(proposedTargetLabel(docs, null)).toBe('根目录')
  expect(proposedTargetLabel(docs, root.docId)).toBe(root.title)
  expect(proposedTargetLabel(docs, child.docId)).toBe(`${root.title} / ${child.title}`)
  expect(proposedTargetLabel(docs, 'draft')).toBe('空白稿')
})

test('requests a new parent for missing, overly deep, detached, or ineligible pages', () => {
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

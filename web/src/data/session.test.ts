// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { Snapshot } from '../domain/document'
import sample from '../../../fixtures/sample.json'
import { WritingSession } from './session'
import { archiveScope } from './directory'

const source = sample as Snapshot
const library = { changes: [], docs: [], treeVersion: 'tree-1' }

it('merges new polish without touching the dirty manuscript or incrementing load', () => {
  const session = new WritingSession({ ...source, runs: [] }, library)
  session.compose(true)
  session.change({ title: 'local' })
  const before = session.get()
  session.reconcile(source)
  expect(session.get().draft).toBe(before.draft)
  expect(session.get().load).toBe(before.load)
  expect(session.get().source.runs).toEqual(source.runs)
  expect(session.get().notice).toBe('收到新的 AI 润色')
  expect(session.get().status).toBe('未保存更改')
})

it('preserves dirty input and the base revision on remote changes', () => {
  const session = new WritingSession(source, library)
  session.change({ title: 'local' })
  session.reconcile({ ...source, revision: 'rev-2', title: 'remote' })
  expect(session.get().draft.title).toBe('local')
  expect(session.get().source.revision).toBe(source.revision)
  expect(session.get().status).toBe('版本冲突')
  session.change({ title: 'still local' })
  expect(session.get().status).toBe('版本冲突')
})

it('syncs clean documents while preserving the editor on metadata-only changes', () => {
  const session = new WritingSession(source, library)
  session.reconcile({ ...source, revision: 'rev-2', parentId: 'draft' })
  expect(session.get().load).toBe(0)
  expect(session.get().source.parentId).toBe('draft')
  session.reconcile({ ...source, revision: 'rev-3', title: 'remote' })
  expect(session.get().draft.title).toBe('remote')
  expect(session.get().status).toBe('已保存')
})

it('checks the original subtree against the library refreshed during the pre-archive save', () => {
  const root = { ...source, hasPolish: true, excerpt: '' }
  const child = { ...root, docId: 'child', parentId: root.docId }
  const leaf = { ...root, docId: 'leaf', parentId: child.docId }
  const other = { ...root, docId: 'other' }
  const before = { changes: [], treeVersion: 'tree-1', docs: [root, child, leaf, other] }
  const scope = archiveScope(before, root.docId)
  const saved = { ...root, revision: 'rev-2' }
  const after = { changes: [], treeVersion: 'tree-2', docs: [saved, child, leaf, other] }
  expect(scope.treeVersion).toBe('tree-1')
  expect(scope.matches(after)).toBe(true)
  expect(scope.matches({ ...after, docs: [saved, child, leaf, { ...other, parentId: child.docId }] })).toBe(false)
  expect(scope.matches({ ...after, docs: [saved, child, other] })).toBe(false)
  expect(scope.matches({ ...after, docs: [saved, child, { ...other, parentId: child.docId }] })).toBe(false)
  expect(scope.matches({ ...after, docs: [other] })).toBe(false)
})

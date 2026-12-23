import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import type { Summary } from './document'
import {
  buildTree, canMove, docBreadcrumb, dropPosition, isDescendant, nodeDepth,
  pendingInbox, subtreeHeight, validMoveTargets,
} from './tree'

const root = { ...sample, hasPolish: true, excerpt: '' } as Summary
const child = { ...root, docId: 'child', title: '二级', parentId: root.docId, sortOrder: 0 }
const leaf = { ...child, docId: 'leaf', title: '三级', parentId: child.docId }
const docs: Summary[] = [
  leaf, { ...root, docId: 'proposal', reviewStatus: 'pending' },
  { ...root, docId: 'archive', reviewStatus: 'archived' },
  { ...root, docId: 'memo', kind: 'memo' }, root,
  { ...child, docId: 'second', sortOrder: 1, reviewStatus: 'approved' }, child,
  { ...root, docId: 'first', title: '另页', sortOrder: 0 },
]

test('builds the tree in sibling order and excludes memos and proposals', () => {
  const tree = buildTree(docs)
  expect(tree.map(node => node.docId)).toEqual(['first', 'sample'])
  expect(tree[1]!.children.map(node => node.docId)).toEqual(['child', 'second'])
  expect(tree[1]!.children[0]!.children[0]?.docId).toBe('leaf')
  expect(pendingInbox(docs).map(doc => doc.docId)).toEqual(['proposal'])
  expect(docBreadcrumb(docs, 'leaf')).toEqual([root.title, child.title])
  expect(docBreadcrumb(docs, 'first')).toEqual([])
})

test('lists eligible parents and rejects non-pages, cycles, and excessive subtree depth', () => {
  expect(nodeDepth(docs, null)).toBe(0)
  expect(nodeDepth(docs, 'leaf')).toBe(3)
  expect(subtreeHeight(docs, 'child')).toBe(2)
  expect(isDescendant(docs, 'sample', 'leaf')).toBe(true)
  expect(isDescendant(docs, 'child', 'second')).toBe(false)
  for (const id of ['memo', 'archive', 'proposal', 'missing']) {
    expect(canMove(docs, id, null)).toBe(false)
    expect(canMove(docs, 'first', id)).toBe(false)
  }
  expect(canMove(docs, 'child', 'child')).toBe(false)
  expect(canMove(docs, 'child', 'leaf')).toBe(false)
  expect(canMove(docs, 'child', 'second')).toBe(false)
  expect(canMove(docs, 'sample', 'first')).toBe(false)
  expect(canMove(docs, 'child', 'first')).toBe(true)
  expect(validMoveTargets(docs, 'child').map(t => t.id)).toEqual([null, 'first', 'sample'])
  expect(validMoveTargets(docs, 'first').map(t => t.id)).toEqual([null, 'sample', 'child', 'second'])
})

test('computes insertion after source removal and validates edge and center drops separately', () => {
  expect(dropPosition(docs, 'child', 'second', 'after')).toEqual({ parentId: 'sample', index: 1 })
  expect(dropPosition(docs, 'child', 'second', 'inside')).toBeNull()
  expect(dropPosition(docs, 'second', 'child', 'before')).toEqual({ parentId: 'sample', index: 0 })
  expect(dropPosition(docs, 'leaf', 'first', 'inside')).toEqual({ parentId: 'first', index: 0 })
  expect(dropPosition(docs, 'child', 'leaf', 'after')).toBeNull()
})

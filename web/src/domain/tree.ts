import type { DirectoryPage, DocId, Summary } from './document'

type Parent = DocId | null
export type TreeNode = DirectoryPage & { children: TreeNode[] }
export type DropZone = 'before' | 'after' | 'inside'

const inTree = (doc: Summary) =>
  doc.kind === 'doc' && doc.reviewStatus !== 'pending' && doc.reviewStatus !== 'archived'

export const pendingInbox = (docs: Summary[]) => docs.filter(doc => doc.reviewStatus === 'pending')
export const pageTitle = (doc: Summary) => doc.title || (doc.docId === 'draft' ? '空白稿' : '未命名文稿')

function ordered(a: Summary, b: Summary) {
  return a.sortOrder - b.sortOrder || (a.docId < b.docId ? -1 : Number(a.docId > b.docId))
}

export function buildTree(docs: Summary[]) {
  const children = new Map<Parent, Summary[]>()
  for (const doc of docs.filter(inTree)) {
    const group = children.get(doc.parentId) ?? []
    group.push(doc)
    children.set(doc.parentId, group)
  }
  function visit(parent: Parent, depth: number): TreeNode[] {
    return (children.get(parent) ?? []).sort(ordered).map(doc => ({
      ...doc, depth, children: depth < 3 ? visit(doc.docId, depth + 1) : [],
    }))
  }
  return visit(null, 1)
}

export function directoryPages(docs: Summary[]) {
  function flatten({ children, ...page }: TreeNode): DirectoryPage[] {
    return [page, ...children.flatMap(flatten)]
  }
  return buildTree(docs).flatMap(flatten)
}

export function lineage(docs: Summary[], id: Parent) {
  const chain: Summary[] = []
  while (id !== null) {
    const doc = docs.find(item => item.docId === id && inTree(item))
    if (!doc || chain.length >= 3) return null
    chain.unshift(doc)
    id = doc.parentId
  }
  return chain
}

export function docBreadcrumb(docs: Summary[], id: DocId) {
  return lineage(docs, id)?.slice(0, -1).map(pageTitle) ?? []
}

export function nodeDepth(docs: Summary[], id: Parent) {
  return lineage(docs, id)?.length ?? Infinity
}

export function isDescendant(docs: Summary[], ancestorId: DocId, targetId: DocId) {
  return lineage(docs, targetId)?.slice(0, -1).some(d => d.docId === ancestorId) ?? false
}

export function subtreeHeight(docs: Summary[], id: DocId) {
  function height(nodes: TreeNode[]): number {
    return nodes.reduce((max, node) => Math.max(max, 1 + height(node.children)), 0)
  }
  function find(nodes: TreeNode[]): number {
    for (const node of nodes) {
      if (node.docId === id) return 1 + height(node.children)
      const result = find(node.children)
      if (result) return result
    }
    return 0
  }
  return find(buildTree(docs))
}

function legalParent(docs: Summary[], source: DocId, height: number, parent: Parent) {
  const chain = lineage(docs, parent)
  return height > 0 && chain !== null && chain.length + height <= 3 && !chain.some(d => d.docId === source)
}

export function canMove(docs: Summary[], sourceId: DocId, targetParentId: Parent) {
  return legalParent(docs, sourceId, subtreeHeight(docs, sourceId), targetParentId)
}

export function destinationOptions(docs: Summary[]) {
  const options = directoryPages(docs).filter(d => d.depth < 3).map(doc => ({
    id: doc.docId, label: [...docBreadcrumb(docs, doc.docId), pageTitle(doc)].join(' / '),
  }))
  return [{ id: null, label: '根目录' }, ...options]
}

export function validMoveTargets(docs: Summary[], sourceId: DocId) {
  const height = subtreeHeight(docs, sourceId)
  return destinationOptions(docs).filter(t => legalParent(docs, sourceId, height, t.id))
}

export function dropPosition(docs: Summary[], source: DocId, target: Parent, zone: DropZone) {
  if (source === target) return null
  const row = docs.find(d => d.docId === target && inTree(d))
  if (!row && (target !== null || zone !== 'inside')) return null
  const parentId = zone === 'inside' ? target : row!.parentId
  if (!canMove(docs, source, parentId)) return null
  const siblings = docs.filter(d => inTree(d) && d.parentId === parentId && d.docId !== source)
  if (zone === 'inside') return { parentId, index: siblings.length }
  const at = siblings.sort(ordered).findIndex(d => d.docId === target)
  return { parentId, index: at + Number(zone === 'after') }
}

export function suggestedTitle(docs: Summary[], doc: Pick<Summary, 'proposedParentId'>) {
  if (doc.proposedParentId === null) return '根目录'
  const parent = docs.find(d => d.docId === doc.proposedParentId && inTree(d))
  return parent ? pageTitle(parent) : '原建议位置已失效'
}

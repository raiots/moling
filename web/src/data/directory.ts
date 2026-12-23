import type { DocId, Snapshot } from '../domain/document'
import { directoryPages, dropPosition, type DropZone } from '../domain/tree'
import { approveDocument, archiveDocument, createDocument, loadLibrary, moveDocument, readDocument } from './client'

export type Library = Awaited<ReturnType<typeof loadLibrary>>
export type DirectoryAction =
  | { type: 'create'; parentId: DocId | null }
  | { type: 'move'; id: DocId; target: DocId | null; zone: DropZone }
  | { type: 'approve'; id: DocId; parentId?: DocId | null }
  | { type: 'archive'; id: DocId; version?: string }

export function archiveScope({ docs, treeVersion }: Library, id: DocId) {
  const root = docs.find(doc => doc.docId === id)
  function subtree(items: Library['docs']) {
    const ids = new Set<DocId>()
    for (const page of directoryPages(items)) {
      if (page.docId === id || (page.parentId && ids.has(page.parentId))) ids.add(page.docId)
    }
    return ids
  }
  const original = subtree(docs)
  function matches(current: Library) {
    const target = current.docs.find(doc => doc.docId === id)
    if (!root || !target || target.reviewStatus !== root.reviewStatus) return false
    if (root.reviewStatus === 'pending') return target.revision === root.revision
    const latest = subtree(current.docs)
    return original.has(id) && latest.size === original.size && [...original].every(item => latest.has(item))
  }
  return { treeVersion, matches }
}

export function refresh() {
  return loadLibrary(AbortSignal.timeout(15000))
}

async function submit(action: DirectoryAction, { docs, treeVersion }: Library, active: Snapshot) {
  if (action.type === 'create') return { saved: await createDocument({ kind: 'doc', parentId: action.parentId }) }
  if (action.type === 'move') {
    const to = dropPosition(docs, action.id, action.target, action.zone)
    if (!to) throw new Error('目标位置无效，请检查层级')
    return moveDocument(action.id, treeVersion, to.parentId, to.index)
  }
  const doc = action.id === active.docId ? active : docs.find(d => d.docId === action.id)
  if (!doc) throw new Error('未找到页面')
  const etag = '"' + doc.revision + '"'
  return action.type === 'archive'
    ? archiveDocument(action.id, doc.reviewStatus === 'pending' ? etag : treeVersion)
    : approveDocument(action.id, etag, action.parentId)
}

type Result = { library: Library; source?: Snapshot; notice?: string; open?: DocId }

async function replacement(library: Library, before: Library, active: Snapshot, previous: DocId): Promise<Result> {
  const pages = directoryPages(library.docs)
  if (!pages.length) {
    const blank = await createDocument({ kind: 'doc' })
    return { library: await refresh(), open: blank.docId }
  }
  const order = directoryPages(before.docs)
  const index = order.findIndex(page => page.docId === active.docId)
  const next = active.reviewStatus === 'pending'
    ? pages.find(page => page.docId === previous)
    : order.slice(index + 1).find(page => pages.some(p => p.docId === page.docId))
  return { library, open: (next ?? pages[pages.length - 1]!).docId }
}

export async function mutate(action: DirectoryAction, before: Library, active: Snapshot, previous: DocId): Promise<Result> {
  const result = await submit(action, before, active)
  const library = await refresh()
  const current = library.docs.find(d => d.docId === active.docId)
  if (result.conflict !== undefined) {
    const notice = '目录已在其他页面更新，已刷新最新结构'
    if (active.reviewStatus !== 'pending') return { library, notice }
    if (!current) return { ...await replacement(library, before, active, previous), notice }
    if (current.revision !== active.revision) return { library, notice, source: await readDocument(active.docId) }
    return { library, notice }
  }
  const saved = result.saved
  if (action.type === 'create') return { library, open: saved.docId }
  if (!current && action.type === 'archive') {
    return replacement(library, before, active, previous)
  }
  if (action.type === 'approve' && saved.docId === active.docId) return { library, source: saved }

  // 同级重排也会递增版本。只接纳目录变更，避免覆盖其他窗口的正文或标签。
  if (action.type !== 'approve' && current && current.revision !== active.revision) {
    const next = saved.docId === active.docId ? saved : await readDocument(active.docId)
    if (next.title === active.title && JSON.stringify(next.humanDoc) === JSON.stringify(active.humanDoc)
      && JSON.stringify(next.tags) === JSON.stringify(active.tags)
      && JSON.stringify(next.citations) === JSON.stringify(active.citations)) return { library, source: next }
  }
  return { library }
}

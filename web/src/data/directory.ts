import type { DocId, Snapshot } from '../domain/document'
import { dropPosition, type DropZone } from '../domain/tree'
import { approveDocument, archiveDocument, createDocument, loadLibrary, moveDocument, readDocument } from './client'

export type Library = Awaited<ReturnType<typeof loadLibrary>>
export type DirectoryAction =
  | { type: 'create'; parentId: DocId | null }
  | { type: 'move'; id: DocId; target: DocId | null; zone: DropZone }
  | { type: 'approve'; id: DocId; parentId?: DocId | null }
  | { type: 'archive'; id: DocId }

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
  if (!doc) throw new Error('未找到待确认提案')
  const etag = '"' + doc.revision + '"'
  return action.type === 'archive'
    ? archiveDocument(action.id, etag)
    : approveDocument(action.id, etag, action.parentId)
}

type Result = { library: Library; source?: Snapshot; notice?: string; open?: DocId }

export async function mutate(action: DirectoryAction, before: Library, active: Snapshot, previous: DocId): Promise<Result> {
  const result = await submit(action, before, active)
  const library = await refresh()
  const current = library.docs.find(d => d.docId === active.docId)
  if (result.conflict !== undefined) {
    const notice = '目录已在其他页面更新，已刷新最新结构'
    if (active.reviewStatus !== 'pending') return { library, notice }
    if (!current) return { library, notice, open: previous }
    if (current.revision !== active.revision) return { library, notice, source: await readDocument(active.docId) }
    return { library, notice }
  }
  const saved = result.saved
  if (action.type === 'create') return { library, open: saved.docId }
  if (action.type === 'archive') return { library, open: previous }
  if (action.type === 'approve' && saved.docId === active.docId) return { library, source: saved }

  // 同级重排也会递增版本。只接纳目录变更，避免覆盖其他窗口的正文或标签。
  if (action.type === 'move' && current && current.revision !== active.revision) {
    const next = saved.docId === active.docId ? saved : await readDocument(active.docId)
    if (next.title === active.title && JSON.stringify(next.humanDoc) === JSON.stringify(active.humanDoc)
      && JSON.stringify(next.tags) === JSON.stringify(active.tags)
      && JSON.stringify(next.citations) === JSON.stringify(active.citations)) return { library, source: next }
  }
  return { library }
}

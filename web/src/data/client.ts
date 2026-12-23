import { humanFields, type DocId, type Manuscript, type Metadata, type Snapshot, type Summary } from '../domain/document'

export type { Summary }
type Editable = Partial<Pick<Metadata, 'tags' | 'citations'>>
type NewDocument = Partial<Manuscript> & Editable & Pick<Metadata, 'kind'> & { parentId?: DocId | null }

const path = '/api/docs'
const documentPath = (id: DocId) => path + '/' + encodeURIComponent(id)

async function json(response: Response) {
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '文稿请求失败')
  return data
}

export async function loadLibrary(signal: AbortSignal) {
  const response = await fetch(path, { signal })
  const docs: Summary[] = await json(response)
  const treeVersion = response.headers.get('ETag')
  if (!Array.isArray(docs) || !treeVersion) throw new Error('文稿列表响应异常')
  return { docs, treeVersion }
}

export async function loadDocuments(signal: AbortSignal) {
  const [health, library] = await Promise.all([
    fetch('/healthz', { signal }).then(json), loadLibrary(signal),
  ])
  if (health.status !== 'ok' || health.mode !== 'demo-local') throw new Error('本地服务响应异常')
  return library
}

export async function readDocument(id: DocId, signal?: AbortSignal): Promise<Snapshot> {
  return json(await fetch(documentPath(id), { signal: signal ?? AbortSignal.timeout(15000) }))
}

async function submit(url: string, method: 'PUT' | 'POST', fields: object, etag?: string) {
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : {}) },
    body: JSON.stringify(fields),
    signal: AbortSignal.timeout(20000),
  })
}

export async function createDocument(fields: NewDocument): Promise<Snapshot> {
  const { kind, parentId, title, humanDoc, tags, citations } = fields
  return json(await submit(path, 'POST', { kind, parentId, title, humanDoc, tags, citations }))
}

async function change(url: string, method: 'PUT' | 'POST', fields: object, etag: string) {
  const response = await submit(url, method, fields, etag)
  const latest = response.headers.get('ETag')
  if (response.status === 412 && latest) return { conflict: latest } as const
  return { saved: await json(response) as Snapshot } as const
}

export function writeDocument(doc: Manuscript & Editable, id: DocId, etag: string) {
  const fields = { ...humanFields(doc), tags: doc.tags, citations: doc.citations }
  return change(documentPath(id) + '/human', 'PUT', fields, etag)
}

export function moveDocument(id: DocId, etag: string, parentId: DocId | null, index: number) {
  return change(documentPath(id) + '/move', 'POST', { parentId, index }, etag)
}

export function approveDocument(id: DocId, etag: string, parentId?: DocId | null) {
  return change(documentPath(id) + '/approve', 'POST', { parentId }, etag)
}

export function archiveDocument(id: DocId, etag: string) {
  return change(documentPath(id) + '/archive', 'POST', {}, etag)
}

export async function deleteDocument(id: DocId, etag: string) {
  const response = await fetch(documentPath(id), {
    method: 'DELETE', headers: { 'If-Match': etag }, signal: AbortSignal.timeout(20000),
  })
  if (response.status === 412) return { conflict: etag } as const
  if (!response.ok) await json(response)
  return { saved: undefined } as const
}

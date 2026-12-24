import { isolateAI } from '../domain/review'
import type { ChangeSet } from './changesets'
import { humanFields, type DocId, type Manuscript, type Metadata, type Snapshot, type Summary } from '../domain/document'

type Editable = Partial<Pick<Metadata, 'tags' | 'citations'>>
type NewDocument = Partial<Manuscript> & Editable & Pick<Metadata, 'kind'> & { parentId?: DocId | null }

const path = '/api/docs'
const endpoint = (url: string) => new URL(url, location.origin)
const documentPath = (id: DocId) => path + '/' + encodeURIComponent(id)

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly docId?: DocId) {
    super(message)
  }
}

const unauthorized = new Set<() => void>()

export function onUnauthorized(notify: () => void) {
  unauthorized.add(notify)
  return () => { unauthorized.delete(notify) }
}

export async function json(response: Response) {
  if (response.ok) return response.json()
  const data = await response.json().catch(() => null)
  if (response.status === 401) unauthorized.forEach(notify => notify())
  throw new HttpError(response.status, data?.error || '文稿请求失败', data?.docId)
}

export async function loadLibrary(signal: AbortSignal) {
  const [response, changes] = await Promise.all([
    fetch(endpoint(path), { signal }), fetch(endpoint('/api/changesets?view=summary'), { signal }).then(json),
  ])
  if (!Array.isArray(changes)) throw new Error('变更单响应异常')
  const docs: Summary[] = await json(response)
  const treeVersion = response.headers.get('ETag')
  if (!Array.isArray(docs) || !treeVersion) throw new Error('文稿列表响应异常')
  return { docs, treeVersion, changes: changes as ChangeSet[] }
}

export async function loadDocuments(signal: AbortSignal) {
  const [health, library] = await Promise.all([
    fetch('/healthz', { signal }).then(json), loadLibrary(signal),
  ])
  if (health.status !== 'ok' || health.mode !== 'demo-local') throw new Error('本地服务响应异常')
  return library
}

export function isolateDraft(source: Snapshot): Snapshot {
  if (source.kind !== 'doc' || source.authorship !== 'ai' || (!source.title && !source.humanDoc.content?.length)) return source
  const { humanDoc, runs } = isolateAI(source.humanDoc, [], source.authorship)
  return {
    ...source, aiTitle: source.aiTitle || source.title, ...humanFields({ title: '', humanDoc }),
    runs: [...runs.map(run => ({ ...run, actor: source.createdBy, docId: source.docId, baseRevision: source.revision })), ...source.runs],
  }
}

export async function readDocument(id: DocId, signal?: AbortSignal): Promise<Snapshot> {
  return isolateDraft(await json(await fetch(endpoint(documentPath(id)), { signal: signal ?? AbortSignal.timeout(15000) })))
}

export async function submit(url: string, method: 'PUT' | 'POST', fields: object, etag?: string) {
  return fetch(endpoint(url), {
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
  return { saved: isolateDraft(await json(response)) } as const
}

export function writeDocument(doc: Manuscript & Editable, id: DocId, etag: string, previousTitle?: string) {
  const fields = { ...humanFields(doc), previousTitle, tags: doc.tags, citations: doc.citations }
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

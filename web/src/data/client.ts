import { humanFields, type DocId, type Manuscript, type Snapshot } from '../domain/document'

export type Summary = {
  docId: DocId
  title: string
  revision: string
  updatedAt: string
  hasPolish: boolean
}

async function get(path: string, signal: AbortSignal) {
  const response = await fetch(path, { signal })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '读取文稿失败')
  return data
}

export async function loadDocuments(signal: AbortSignal): Promise<Summary[]> {
  const [health, docs] = await Promise.all([get('/healthz', signal), get('/api/docs', signal)])
  if (health.status !== 'ok' || health.mode !== 'demo-local' || !Array.isArray(docs)) {
    throw new Error('本地服务响应异常')
  }
  return docs
}

export async function readDocument(id: DocId, signal?: AbortSignal): Promise<Snapshot> {
  return get('/api/docs/' + id, signal ?? AbortSignal.timeout(15000))
}

export async function writeDocument(doc: Manuscript, id: DocId, etag: string) {
  const response = await fetch('/api/docs/' + id + '/human', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': etag },
    body: JSON.stringify(humanFields(doc)),
    signal: AbortSignal.timeout(20000),
  })
  const latest = response.headers.get('ETag')
  if (response.status === 412 && latest) return { conflict: latest } as const
  if (!response.ok) throw new Error('保存失败')
  return { saved: await response.json() as Snapshot } as const
}

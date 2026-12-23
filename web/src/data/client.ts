export type Summary = {
  docId: string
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

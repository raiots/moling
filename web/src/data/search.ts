import type { SearchHit } from '../domain/search'

export async function searchDocuments(query: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q: query })
  const response = await fetch('/api/search?' + params, { signal })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '搜索失败')
  if (!Array.isArray(data)) throw new Error('搜索结果异常')
  return data
}

import type { Summary } from './document'

export type SearchHit = Pick<Summary,
  'docId' | 'title' | 'kind' | 'parentId' | 'tags' | 'authorship' | 'createdAt' | 'updatedAt'
> & {
  snippet: string
  matchFields: ('title' | 'body' | 'tag')[]
}

type HighlightPart = { text: string; highlight: boolean }

export function highlightParts(text: string, query: string): HighlightPart[] {
  if (!text) return []
  const terms = query.split(/\s+/u).filter(Boolean).map(term => term.replace(/^#(?=.)/u, ''))
  if (!terms.length) return [{ text, highlight: false }]

  const pattern = [...new Set(terms)].sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const parts: HighlightPart[] = []
  let end = 0
  // 零宽前瞻保留重叠的命中区间。
  for (const match of text.matchAll(new RegExp(`(?=(${pattern}))`, 'giu'))) {
    const start = match.index
    const next = start + match[1]!.length
    if (next <= end) continue
    if (start > end) parts.push({ text: text.slice(end, start), highlight: false })
    const last = parts.at(-1)
    if (last?.highlight) last.text += text.slice(end, next)
    else parts.push({ text: text.slice(start, next), highlight: true })
    end = next
  }
  if (end < text.length) parts.push({ text: text.slice(end), highlight: false })
  return parts
}

import type { JSONContent } from '@tiptap/core'
import type { DocId, Summary } from './document'

export type TimelineFilter = {
  kind: 'memo' | 'doc' | 'all'
  authorship: 'all' | 'human' | 'ai' | 'mixed'
  tag: string | null
}

export const memoFilter: TimelineFilter = { kind: 'memo', authorship: 'all', tag: null }

function visible(doc: Summary, kind: TimelineFilter['kind']) {
  return doc.reviewStatus !== 'pending' && doc.reviewStatus !== 'archived' && (kind === 'all' || doc.kind === kind)
}

function nanos(date: string) {
  const fraction = date.match(/\.(\d+)/)?.[1] ?? ''
  return Number(fraction.padEnd(9, '0').slice(3, 9))
}

export function filterTimeline(docs: Summary[], { kind, authorship, tag }: TimelineFilter) {
  return docs.filter(doc => visible(doc, kind) && (authorship === 'all' || doc.authorship === authorship)
    && (tag === null || doc.tags.includes(tag))).sort((a, b) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt) || nanos(b.createdAt) - nanos(a.createdAt) ||
    (a.docId < b.docId ? -1 : Number(a.docId > b.docId)))
}

export function collectTags(docs: Summary[], kind: TimelineFilter['kind']) {
  const tags = docs.filter(doc => visible(doc, kind)).flatMap(doc => doc.tags)
  return [...new Set(tags)].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

export function inlineTags(text: string) {
  return text.matchAll(/#([\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*)/gu)
}

export function extractInlineTags(text: string, manual: string[] = []) {
  const tags = new Set(manual)
  for (const match of inlineTags(text)) tags.add(match[1]!)
  return [...tags]
}

export function resolveCitations(docs: Summary[], citations: DocId[]) {
  const memos = new Map(docs.filter(doc => visible(doc, 'memo')).map(doc => [doc.docId, doc]))
  return [...new Set(citations)].flatMap(id => memos.get(id) ?? [])
}

export function memoDoc(text: string, nextId: () => string): JSONContent {
  return {
    type: 'doc',
    content: text.split(/\r?\n/).map(line => ({
      type: 'paragraph', attrs: { id: nextId() }, content: line ? [{ type: 'text', text: line }] : [],
    })),
  }
}

export function memoText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'inlineMath' || node.type === 'blockMath') return node.attrs?.latex ?? ''
  const inline = ['paragraph', 'heading', 'codeBlock'].includes(node.type ?? '')
  return (node.content ?? []).map(memoText).join(inline ? '' : '\n')
}

export function timestamp(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

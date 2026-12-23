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

export function newestFirst(a: Summary, b: Summary) {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || nanos(b.createdAt) - nanos(a.createdAt) ||
    (a.docId < b.docId ? -1 : Number(a.docId > b.docId))
}

export function filterTimeline(docs: Summary[], { kind, authorship, tag }: TimelineFilter) {
  return docs.filter(doc => visible(doc, kind) && (authorship === 'all' || doc.authorship === authorship)
    && (tag === null || doc.tags.includes(tag))).sort(newestFirst)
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

function inlineSlice(block: JSONContent, start: number, end: number) {
  if (start === end) return []
  if (!['paragraph', 'heading', 'codeBlock'].includes(block.type ?? '')) {
    return [{ type: 'text', text: memoText(block).slice(start, end) }]
  }
  const nodes: JSONContent[] = []
  let offset = 0
  for (const node of block.content ?? []) {
    const text = memoText(node)
    const limit = offset + text.length
    if (offset >= start && limit <= end) nodes.push(node)
    else if (limit > start && offset < end) {
      const part = text.slice(Math.max(0, start - offset), end - offset)
      if (part) nodes.push({ type: 'text', text: part, marks: node.marks })
    }
    offset = limit
  }
  return nodes
}

// 用输入后的光标限定本次替换范围，避免在重复段落之间重新分配 ID。
export function editMemo(doc: JSONContent, value: string, caret: number, nextId: () => string): JSONContent {
  const blocks = doc.content ?? []
  const lines = blocks.map(memoText)
  const before = lines.join('\n')
  if (value === before) return doc
  if (!blocks.length) return memoDoc(value, nextId)
  let suffix = 0
  while (value.length - suffix > caret && before.at(-suffix - 1) === value.at(-suffix - 1)) suffix++
  let from = 0
  while (from < Math.min(caret, before.length - suffix) && before[from] === value[from]) from++
  if (from && /[\uD800-\uDBFF]/.test(value[from - 1]!)) from--
  const inserted = value.slice(from, value.length - suffix)
  let first = 0
  let last = blocks.length - 1
  while (from > lines[first]!.length) from -= lines[first++]!.length + 1
  while (suffix > lines[last]!.length) suffix -= lines[last--]!.length + 1
  const left = blocks[first]!
  const right = blocks[last]!
  const end = lines[last]!.length
  const replacement = memoDoc(inserted, nextId).content!
  const head = replacement[0]!
  const tail = replacement.at(-1)!
  if (left.type === 'paragraph') head.attrs = left.attrs
  if (first === last && head === tail && ['heading', 'codeBlock'].includes(left.type ?? '')) {
    head.type = left.type
    head.attrs = left.attrs
  }
  head.content = [...inlineSlice(left, 0, from), ...head.content!]
  tail.content = [...tail.content!, ...inlineSlice(right, end - suffix, end)]
  for (const paragraph of new Set([head, tail])) {
    const merged: JSONContent[] = []
    for (const node of paragraph.content!) {
      const prior = merged.at(-1)
      if (prior?.text && node.text && !prior.marks?.length && !node.marks?.length) {
        merged[merged.length - 1] = { type: 'text', text: prior.text + node.text }
      } else merged.push(node)
    }
    paragraph.content = merged
  }
  return { ...doc, content: [...blocks.slice(0, first), ...replacement, ...blocks.slice(last + 1)] }
}

export function timestamp(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

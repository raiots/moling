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

export function canInlineEditMemo(doc: JSONContent): boolean {
  if (doc.type !== 'doc' || doc.marks?.length || !doc.content) return false
  return doc.content.every(block => {
    if (block.type !== 'paragraph' || block.marks?.length) return false
    return (block.content ?? []).every(node => {
      if (node.marks?.length || node.content?.length) return false
      return node.type === 'hardBreak' || (node.type === 'text' && typeof node.text === 'string')
    })
  })
}

function memoLines(blocks: JSONContent[]) {
  const lines: { start: JSONContent; text: string }[] = []
  for (const block of blocks) {
    let line = { start: block, text: '' }
    lines.push(line)
    for (const node of block.content ?? []) {
      const parts = memoText(node).split('\n')
      line.text += parts[0]
      for (const text of parts.slice(1)) {
        line = { start: node, text }
        lines.push(line)
      }
    }
  }
  return lines
}

// 文本框中的换行可能来自段落边界、硬换行或文本本身，编辑时保留原有边界类型。
function memoBlocks(lines: ReturnType<typeof memoLines>) {
  const blocks: JSONContent[] = []
  let content: JSONContent[] = []
  for (const { start, text } of lines) {
    if (start.type === 'paragraph') {
      content = []
      blocks.push({ ...start, content })
    } else if (start.type === 'hardBreak') {
      content.push(start)
    } else {
      const previous = content.at(-1)
      if (previous?.type === 'text') previous.text += '\n' + text
      else content.push({ type: 'text', text: '\n' + text })
      continue
    }
    if (text) content.push({ type: 'text', text })
  }
  return blocks
}

// 用输入后的光标限定本次替换范围，避免在重复段落之间重新分配 ID。
export function editMemo(doc: JSONContent, value: string, caret: number, nextId: () => string): JSONContent {
  if (!canInlineEditMemo(doc)) throw new Error('请使用正文编辑器修改富文本随记')
  if (!doc.content?.length) return memoDoc(value, nextId)
  const lines = memoLines(doc.content)
  const before = lines.map(line => line.text).join('\n')
  if (value === before) return doc
  let suffix = 0
  while (value.length - suffix > caret && before.at(-suffix - 1) === value.at(-suffix - 1)) suffix++
  let from = 0
  while (from < Math.min(caret, before.length - suffix) && before[from] === value[from]) from++
  const inserted = value.slice(from, value.length - suffix)
  let first = 0
  let last = lines.length - 1
  while (from > lines[first]!.text.length) from -= lines[first++]!.text.length + 1
  while (suffix > lines[last]!.text.length) suffix -= lines[last--]!.text.length + 1
  const replacement = inserted.split('\n').map((text, i) => ({
    text, start: first + i <= last ? lines[first + i]!.start : { type: 'paragraph', attrs: { id: nextId() } },
  }))
  replacement[0]!.text = lines[first]!.text.slice(0, from) + replacement[0]!.text
  if (suffix) replacement.at(-1)!.text += lines[last]!.text.slice(-suffix)
  const content = memoBlocks([...lines.slice(0, first), ...replacement, ...lines.slice(last + 1)])
  return { ...doc, content }
}

export function timestamp(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

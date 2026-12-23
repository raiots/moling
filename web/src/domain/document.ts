import type { JSONContent } from '@tiptap/core'
import { humanMarkdown } from './markdown'

export type DocId = string
export type Metadata = {
  kind: 'doc' | 'memo'
  parentId: DocId | null
  sortOrder: number
  tags: string[]
  createdAt: string
  authorship: 'human' | 'ai' | 'mixed'
  createdBy: string
  reviewStatus: 'none' | 'pending' | 'approved' | 'archived'
  proposedParentId: DocId | null
  proposedReason: string
  citations: DocId[]
}
export type Manuscript = { title: string; humanDoc: JSONContent }
export type Run = {
  schemaVersion: number
  docId: DocId
  runId: string
  baseRevision: string
  actor: string
  origin: 'ai'
  label: string
  groups: {
    id: string
    action?: '' | 'replace' | 'delete'
    reason?: string
    sources: { id: string; digest: string; snapshotText: string }[]
    outputs: { id: string; text: string }[]
  }[]
}

export type Snapshot = Manuscript & Metadata & {
  docId: DocId
  revision: string
  schemaVersion: 1
  humanMarkdown: string
  updatedAt: string
  runs: Run[]
}

export function editableDoc(doc: JSONContent, firstId: string): JSONContent {
  if (doc.content?.length) return doc
  return { type: 'doc', content: [{ type: 'paragraph', attrs: { id: firstId } }] }
}

export function humanFields({ title, humanDoc }: Manuscript) {
  return { schemaVersion: 1, title, humanDoc, humanMarkdown: humanMarkdown(title, humanDoc) }
}

export type Summary = Omit<Snapshot, 'schemaVersion' | 'humanDoc' | 'humanMarkdown' | 'runs'> & {
  hasPolish: boolean
  excerpt: string
}

export type DirectoryPage = Summary & { depth: number }

export { directoryPages } from './tree'

import type { DocId, Summary } from './document'
import { destinationOptions } from './tree'

function submillis(iso: string) {
  const fraction = iso.match(/\.(\d+)/)?.[1] ?? ''
  return Number(fraction.padEnd(9, '0').slice(3, 9))
}

function newestFirst(field: 'createdAt' | 'updatedAt') {
  return (a: Summary, b: Summary) =>
    Date.parse(b[field]) - Date.parse(a[field]) || submillis(b[field]) - submillis(a[field]) ||
    (a.docId < b.docId ? -1 : Number(a.docId > b.docId))
}

export function partitionAiDocs(docs: Summary[]) {
  const pending: Summary[] = []
  const approved: Summary[] = []
  for (const doc of docs) {
    if (doc.authorship === 'human' || doc.reviewStatus === 'archived') continue
    if (doc.reviewStatus === 'pending') pending.push(doc)
    else approved.push(doc)
  }
  return { pending: pending.sort(newestFirst('createdAt')), approved: approved.sort(newestFirst('updatedAt')) }
}

export function reviewTargets(docs: Summary[]) {
  const options = destinationOptions(docs)
  const labels = new Map(options.map(({ id, label }) => [id, label]))
  return {
    options,
    has: (id: DocId | null) => labels.has(id),
    label: (id: DocId | null) => labels.get(id) ?? '建议位置已变动，请改选',
  }
}

export function proposedTargetLabel(docs: Summary[], parentId: DocId | null) {
  return reviewTargets(docs).label(parentId)
}

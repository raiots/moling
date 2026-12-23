import type { DocId, Summary } from './document'
import { destinationOptions, pendingInbox } from './tree'
import { newestFirst } from './timeline'

export function pendingProposals(docs: Summary[]) {
  return pendingInbox(docs).filter(doc => doc.authorship !== 'human').sort(newestFirst)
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

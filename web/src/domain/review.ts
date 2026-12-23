import type { JSONContent } from '@tiptap/core'
import type { Run } from './document'
import { paragraphDigestSync } from './digest'

export const modes = ['human-only', 'compare', 'ai-only'] as const
export type Mode = typeof modes[number]
type PolishStatus = 'fresh' | 'stale' | 'unlinked' | 'ambiguous'

export function isLegacyMode(saved: string | null) {
  return saved === 'focus-human' || saved === 'focus-ai'
}

export function readingMode(saved: string | null, runs: Run[]): Mode {
  if (isLegacyMode(saved)) return 'compare'
  return modes.find(mode => mode === saved) ?? (runs.length ? 'compare' : 'human-only')
}

export function canEdit(mode: Mode) {
  return mode !== 'ai-only'
}

export function resolvePolishState(doc: JSONContent, runs: Run[]) {
  const paragraphs = new Map<string, JSONContent | null>()
  for (const node of doc.content ?? []) {
    const id = node.attrs?.id
    if (node.type !== 'paragraph' || typeof id !== 'string' || !id) continue
    paragraphs.set(id, paragraphs.has(id) ? null : node)
  }

  return runs.flatMap(run => {
    const seen = new Set<string>()
    const repeated = new Set<string>()
    for (const { sources } of run.groups) {
      for (const { id } of sources) {
        if (id && seen.has(id)) repeated.add(id)
        seen.add(id)
      }
    }
    return run.groups.map(group => {
      const source = group.sources[0]
      const paragraph = source && paragraphs.get(source.id)
      let status: PolishStatus
      if (group.sources.length > 1 || paragraph === null || (source && repeated.has(source.id))) status = 'ambiguous'
      else if (!paragraph || !source) status = 'unlinked'
      else status = paragraphDigestSync(paragraph) === source.digest ? 'fresh' : 'stale'
      return {
        runId: run.runId,
        groupId: group.id,
        sourceId: status === 'fresh' || status === 'stale' ? source?.id : undefined,
        snapshotText: group.sources.length === 1 ? source?.snapshotText : undefined,
        status,
        action: group.action || 'replace' as const,
        reason: group.reason,
        outputs: group.outputs,
      }
    })
  })
}

export function projectAiOnly(doc: JSONContent, runs: Run[]) {
  return resolvePolishState(doc, runs).flatMap(({ outputs, ...group }) =>
    group.action === 'delete'
      ? [{ ...group, id: group.groupId, text: 'AI 建议删除此段' }]
      : outputs.map(output => ({ ...group, ...output })))
}

export type PolishOutput = ReturnType<typeof projectAiOnly>[number]

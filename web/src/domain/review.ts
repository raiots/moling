import type { JSONContent } from '@tiptap/core'
import type { Authorship, Metadata, Run } from './document'
import { humanMarkdown } from './markdown'
import { memoText } from './timeline'
import { paragraphDigestSync } from './digest'

export const modes = ['human-only', 'compare', 'ai-only'] as const
export type Mode = typeof modes[number]
type PolishStatus = 'fresh' | 'stale' | 'unlinked' | 'ambiguous'

export function isLegacyMode(saved: string | null) {
  return saved === 'focus-human' || saved === 'focus-ai'
}

export function readingMode(saved: string | null, runs: Run[], authorship?: Authorship): Mode {
  if (isLegacyMode(saved)) return 'compare'
  return modes.find(mode => mode === saved) ?? (runs.length || authorship === 'ai' ? 'compare' : 'human-only')
}

export function canEdit(mode: Mode, status?: Metadata['reviewStatus']) {
  return mode !== 'ai-only' && status !== 'archived' && (status !== 'pending' || mode === 'human-only')
}

export function resolvePolishState(doc: JSONContent, runs: Run[]) {
  const paragraphs = new Map<string, JSONContent | null>()
  for (const node of doc.content ?? []) {
    const id = node.attrs?.id
    if (node.type !== 'paragraph' || typeof id !== 'string' || !id) continue
    paragraphs.set(id, paragraphs.has(id) ? null : node)
  }

  const digests = new Map<string, string>()
  return runs.flatMap(run => {
    const seen = new Set<string>()
    const repeated = new Set<string>()
    for (const { sources, action } of run.groups) {
      if (action === 'insert') continue
      for (const { id } of sources) {
        if (id && seen.has(id)) repeated.add(id)
        seen.add(id)
      }
    }
    return run.groups.map(group => {
      const source = group.sources[0]
      const insert = group.action === 'insert'
      const id = insert ? group.anchorId : source?.id
      const paragraph = id ? paragraphs.get(id) : undefined
      let status: PolishStatus
      if (insert && (group.position ?? 'end') === 'end' && !id && !source) status = 'fresh'
      else if (group.sources.length > 1 || paragraph === null || (!insert && id && repeated.has(id))) status = 'ambiguous'
      else if (!id || !paragraph || (source && source.id !== id)) status = 'unlinked'
      else if (!source) status = 'fresh'
      else {
        const digest = digests.get(id) ?? paragraphDigestSync(paragraph)
        digests.set(id, digest)
        status = digest === source.digest ? 'fresh' : 'stale'
      }
      return {
        runId: run.runId,
        groupId: group.id,
        position: insert ? group.position ?? 'end' as const : undefined,
        sourceId: status === 'fresh' || status === 'stale' ? id : undefined,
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
      ? [{ ...group, id: group.groupId, text: 'AI 建议删除此段', block: undefined, first: true }]
      : outputs.map((output, index) => ({ ...group, ...output, first: index === 0 })))
}

export type PolishOutput = ReturnType<typeof projectAiOnly>[number]

export function isolateAI(doc: JSONContent, runs: Run[], authorship?: Authorship) {
  if (authorship !== 'ai' || runs.length || !doc.content?.length) return { humanDoc: doc, runs }
  const outputs = doc.content.map((block, index) => ({
    id: 'draft-' + (index + 1), text: block.type === 'horizontalRule' ? '---' : memoText(block), block,
  })).filter(o => o.text.trim())
  const initial: Run = {
    schemaVersion: 1, docId: '', baseRevision: '', actor: '', origin: 'ai', label: 'AI 初稿', runId: 'ai-draft-1',
    groups: [{ id: 'draft', action: 'insert', position: 'end', sources: [], outputs }],
  }
  return { humanDoc: { type: 'doc', content: [] }, runs: outputs.length ? [initial] : [] }
}

type MergedBlock = { origin: 'human'; node: JSONContent; blockIndex: number } | { origin: 'ai'; node: JSONContent; output: PolishOutput }

export function projectMerged(doc: JSONContent, runs: Run[], authorship?: Authorship) {
  const isolated = isolateAI(doc, runs, authorship)
  const before = new Map<string, PolishOutput[]>()
  const after = new Map<string, PolishOutput[]>()
  const edits = new Map<string, PolishOutput>()
  const end: PolishOutput[] = []
  for (const output of projectAiOnly(isolated.humanDoc, isolated.runs)) {
    if (output.status !== 'fresh') continue
    const id = output.sourceId
    if (output.position === 'end') end.push(output)
    else if (id && output.position) {
      const index = output.position === 'before' ? before : after
      if (!index.has(id)) index.set(id, [])
      index.get(id)!.push(output)
    } else if (id) edits.set(id, output)
  }
  const result: MergedBlock[] = []
  function emit(output: PolishOutput) {
    const node = output.block ?? { type: 'paragraph', content: [{ type: 'text', text: output.text }] }
    result.push({ origin: 'ai', node, output })
  }
  const content = isolated.humanDoc.content ?? []
  for (const [blockIndex, node] of content.entries()) {
    const id = node.attrs?.id
    before.get(id)?.forEach(emit)
    const edit = edits.get(id)
    if (edit?.action === 'replace') emit(edit)
    else if (!edit && (content.length > 1 || node.type !== 'paragraph' || node.content?.length)) result.push({ origin: 'human', node, blockIndex })
    after.get(id)?.forEach(emit)
  }
  end.forEach(emit)
  return result
}

export function mergedMarkdown(title: string, doc: JSONContent, runs: Run[], authorship?: Authorship) {
  return humanMarkdown(title, { type: 'doc', content: projectMerged(doc, runs, authorship).map(b => b.node) })
}

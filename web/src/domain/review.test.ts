import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import draft from '../../../fixtures/draft.json'
import { humanFields, type Run } from './document'
import { isolateAI, mergedMarkdown, projectMerged, modes, projectAiOnly, readingMode, resolvePolishState } from './review'

const runs = sample.runs as Run[]
const doc = sample.humanDoc

test('prefers valid reading preferences and defaults to the batch mode', () => {
  expect(modes).toEqual(['human-only', 'compare', 'ai-only'])
  expect(readingMode('unknown', draft.runs)).toBe('human-only')
  expect(readingMode(null, draft.runs)).toBe('human-only')
  expect(readingMode(null, runs)).toBe('compare')
  expect(readingMode('unknown', runs)).toBe('compare')
  for (const mode of modes) expect(readingMode(mode, runs)).toBe(mode)
})

test.each(['focus-human', 'focus-ai'])('migrates legacy %s to comparison mode with or without suggestions', mode => {
  expect(readingMode(mode, draft.runs)).toBe('compare')
  expect(readingMode(mode, runs)).toBe('compare')
})

test('links duplicates by ID and marks only the edited third paragraph stale while retaining its draft', () => {
  const updated = structuredClone(doc)
  expect(resolvePolishState(doc, runs).map(g => [g.sourceId, g.status]))
    .toEqual([['p1', 'fresh'], ['p3', 'fresh']])
  updated.content[2]!.content[0]!.text += '修改'
  const outputs = projectAiOnly(updated, runs)
  expect(outputs.map(o => [o.id, o.status])).toEqual([['a1', 'fresh'], ['a2', 'stale']])
  expect(outputs[1]!.snapshotText).toBe(doc.content[2]!.content[0]!.text)
  const markdown = humanFields({ ...sample, humanDoc: updated }).humanMarkdown
  expect(markdown).toBe(sample.humanMarkdown + '修改')
  for (const output of outputs) expect(markdown).not.toContain(output.text)
})

test('renders AI-only output in batch order regardless of missing or reordered source paragraphs', () => {
  const reversed = { ...doc, content: doc.content.toReversed() }
  expect(projectAiOnly(reversed, runs).map(o => o.id)).toEqual(['a1', 'a2'])
  expect(projectAiOnly(draft.humanDoc, draft.runs)).toEqual([])
  expect(projectAiOnly(draft.humanDoc, runs).map(o => o.status)).toEqual(['unlinked', 'unlinked'])
})

test('never falls back to text or position for ambiguous, missing, or nested sources', () => {
  const first = doc.content[0]!
  const invalid = { type: 'doc', content: [first, first, { type: 'blockquote', content: doc.content }] }
  const results = resolvePolishState(invalid, runs)
  expect(results.map(g => g.status)).toEqual(['ambiguous', 'unlinked'])
  expect(results.every(g => !g.sourceId)).toBe(true)
  const modified = structuredClone(runs)
  const [a, b] = modified[0]!.groups
  a!.sources.push(...b!.sources)
  b!.sources[0]!.id = ''
  expect(resolvePolishState(doc, modified).map(g => g.status)).toEqual(['ambiguous', 'unlinked'])
})

test('flags reused source IDs within a batch but allows reuse across batches', () => {
  const repeated = structuredClone(runs)
  repeated[0]!.groups[1]!.sources[0]!.id = 'p1'
  expect(projectAiOnly(doc, repeated).map(o => o.status)).toEqual(['ambiguous', 'ambiguous'])
  expect(projectAiOnly(doc, [...runs, { ...runs[0]!, runId: 'other' }]).map(o => o.status))
    .toEqual(['fresh', 'fresh', 'fresh', 'fresh'])
})

test('keeps deletion slots in run order with a stale source snapshot', () => {
  const batch = structuredClone(runs)
  const group = batch[0]!.groups[0]!
  group.action = 'delete'
  group.reason = '内容重复'
  group.outputs = []
  const changed = structuredClone(doc)
  changed.content[0]!.content[0]!.text += '修改'
  const items = projectAiOnly(changed, batch)
  expect(items[0]).toMatchObject({ action: 'delete', reason: '内容重复', sourceId: 'p1', status: 'stale' })
  expect(items[1]).toMatchObject({ id: 'a2', status: 'fresh' })
  expect(humanFields({ ...sample, humanDoc: changed }).humanMarkdown).not.toContain('内容重复')
})

test('isolates historical AI paragraphs before editing and merges new end insertions', () => {
  const legacy = isolateAI(doc, [], 'ai')
  expect(legacy.humanDoc.content).toEqual([])
  expect(humanFields({ title: '', humanDoc: legacy.humanDoc }).humanMarkdown).toBe('')
  expect(projectAiOnly(legacy.humanDoc, legacy.runs).map(o => o.action)).toEqual(['insert', 'insert', 'insert'])
  expect(projectMerged(doc, [], 'ai').map(b => b.origin)).toEqual(['ai', 'ai', 'ai'])
  expect(mergedMarkdown(sample.title, legacy.humanDoc, legacy.runs, 'ai')).toBe(sample.humanMarkdown)
  expect(readingMode(null, [], 'ai')).toBe('compare')
})

test('orders insertions around replacements and deletions, retaining the edited draft when stale', () => {
  const run = structuredClone(runs[0]!)
  const [first, last] = run.groups
  last!.action = 'delete'
  last!.outputs = []
  for (const position of ['after', 'before', 'end'] as const) {
    run.groups.push({ action: 'insert', id: position, position, anchorId: position === 'end' ? undefined : 'p1',
      sources: position === 'end' ? [] : first!.sources, outputs: [{ id: position, text: position }] })
  }
  const expected = ['before', first!.outputs[0]!.text, 'after', doc.content[1]!.content[0]!.text, 'end']
  expect(mergedMarkdown('Title', doc, [run])).toBe(['# Title', ...expected].join('\n\n'))
  expect(projectMerged(doc, [run]).map(b => b.origin)).toEqual(['ai', 'ai', 'ai', 'human', 'ai'])
  expect(humanFields(sample).humanMarkdown).toBe(sample.humanMarkdown)
  const edited = structuredClone(doc)
  edited.content[0]!.content[0]!.text = 'updated'
  edited.content[2]!.content[0]!.text = 'restored'
  expect(mergedMarkdown('', edited, [run])).toBe(['updated', expected[3], 'restored', 'end'].join('\n\n'))
  expect(mergedMarkdown('', doc, [run, ...runs])).toContain(runs[0]!.groups[1]!.outputs[0]!.text)
})

test('keeps unchanged structural blocks, formatting and empty lines in the final export', () => {
  const rich = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '标题' }] },
    { type: 'paragraph', attrs: { id: 'gap' } },
    { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '引用' }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '要点', marks: [{ type: 'bold' }] },
    ] }] }] },
    { type: 'codeBlock', content: [{ type: 'text', text: 'x = 1' }] },
    { type: 'blockMath', attrs: { latex: 'x^2' } },
  ] }
  expect(projectMerged(rich, runs).map(b => b.node)).toEqual(rich.content)
  expect(mergedMarkdown('文稿', rich, runs)).toBe(humanFields({ title: '文稿', humanDoc: rich }).humanMarkdown)
})

test('keeps multiple end insertions in order and drops missing or ambiguous anchors', () => {
  const makeRun = (id: string): Run => ({ ...runs[0]!, runId: id, groups: [
    { action: 'insert', position: 'after', anchorId: 'p1', id: 'linked', sources: [], outputs: [{ id: 'a', text: 'linked' }] },
    { action: 'insert', id: 'end', sources: [], outputs: [{ id: 'b', text: id }, { id: 'c', text: '尾' }] },
  ] })
  const batches = [makeRun('甲'), makeRun('乙')]
  expect(mergedMarkdown('', draft.humanDoc, batches)).toBe('甲\n\n尾\n\n乙\n\n尾')
  const duplicate = { type: 'doc', content: [doc.content[0]!, doc.content[0]!] }
  expect(mergedMarkdown('', duplicate, batches)).not.toContain('linked')
})

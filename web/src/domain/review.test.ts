import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import draft from '../../../fixtures/draft.json'
import { humanFields, type Run } from './document'
import { modes, projectAiOnly, readingMode, resolvePolishState } from './review'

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

// @vitest-environment jsdom
import { expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import type { Run } from '../domain/document'
import { projectAiOnly, type PolishOutput } from '../domain/review'
import { renderPolish } from '../review/polishBlock'
import { outputKey } from './readingAnchor'

function render(output: PolishOutput) {
  const node = document.createElement('div')
  renderPolish(node, output)
  return node
}

test('resolves repeated group IDs to the correct run and paragraph across views', () => {
  const run = sample.runs[0] as Run
  const runs = run.groups.map((group, i) => ({ ...run, runId: 'run-' + i, groups: [{ ...group, id: 'g1' }] }))
  const outputs = projectAiOnly(sample.humanDoc, runs)
  const compare = outputs.map(render)
  const ai = outputs.map(render).reverse()
  expect(compare.map(node => node.dataset.runId)).toEqual(['run-0', 'run-1'])
  expect(compare.map(anchor => ai.find(node => outputKey(node) === outputKey(anchor))?.dataset.sourceId)).toEqual(['p1', 'p3'])
  expect(outputKey(document.createElement('p'))).toBeUndefined()
})

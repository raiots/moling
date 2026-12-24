import { expect, test } from 'vitest'
import { diffText } from './diff'

test('diffs Chinese glyphs and Latin words without losing whitespace', () => {
  expect(diffText('风从 west 来。', '风自 east 来。')).toEqual([
    { type: 'equal', text: '风' }, { type: 'del', text: '从' }, { type: 'ins', text: '自' },
    { type: 'equal', text: ' ' }, { type: 'del', text: 'west' }, { type: 'ins', text: 'east' },
    { type: 'equal', text: ' 来。' },
  ])
  expect(diffText('', '')).toEqual([])
  expect(diffText('a', 'a')).toEqual([{ type: 'equal', text: 'a' }])
})

test.each([['', '🌱'], ['a', ''], ['<old>\n尾', '<new>\n尾'], ['甲'.repeat(50000), '乙'.repeat(50000)]])(
  'reconstructs both inputs in case %#', (before, after) => {
    const parts = diffText(before, after)
    expect(parts.filter(s => s.type !== 'ins').map(s => s.text).join('')).toBe(before)
    expect(parts.filter(s => s.type !== 'del').map(s => s.text).join('')).toBe(after)
  })

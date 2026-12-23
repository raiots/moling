import { describe, expect, it } from 'vitest'
import { highlightParts } from './search'

describe('Search highlighting', () => {
  it('preserves case, punctuation, and whitespace across keyword and tag matches', () => {
    expect(highlightParts('载荷 Aero  #载荷。AERO', '  aero　#载荷 ')).toEqual([
      { text: '载荷', highlight: true },
      { text: ' ', highlight: false },
      { text: 'Aero', highlight: true },
      { text: '  #', highlight: false },
      { text: '载荷', highlight: true },
      { text: '。', highlight: false },
      { text: 'AERO', highlight: true },
    ])
  })

  it('merges overlapping matches and preserves Unicode characters', () => {
    expect(highlightParts('🌱Banana测点', 'ana NAN ana')).toEqual([
      { text: '🌱B', highlight: false },
      { text: 'anana', highlight: true },
      { text: '测点', highlight: false },
    ])
  })

  it('treats HTML and regex metacharacters as plain text', () => {
    const text = '<img src=x onerror=alert(1)> [a+b].* /\\'
    const parts = highlightParts(text, '<img [a+b].* /\\')
    expect(parts.map(p => p.text).join('')).toBe(text)
    expect(parts.filter(p => p.highlight).map(p => p.text)).toEqual(['<img', '[a+b].*', '/\\'])
  })

  it('preserves the original text for empty queries and missing matches', () => {
    for (const q of ['', ' \n ', '未命中']) {
      expect(highlightParts('原文', q)).toEqual([{ text: '原文', highlight: false }])
    }
    expect(highlightParts('', '查询')).toEqual([])
  })
})

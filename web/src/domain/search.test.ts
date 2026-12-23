import { describe, expect, it } from 'vitest'
import { highlightParts } from './search'

describe('搜索高亮', () => {
  it('保留原始大小写、标点和空白，匹配多个关键词及标签', () => {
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

  it('合并重叠匹配，保留 Unicode 字符', () => {
    expect(highlightParts('🌱Banana测点', 'ana NAN ana')).toEqual([
      { text: '🌱B', highlight: false },
      { text: 'anana', highlight: true },
      { text: '测点', highlight: false },
    ])
  })

  it('将 HTML 和正则表达式元字符作为普通文本处理', () => {
    const text = '<img src=x onerror=alert(1)> [a+b].* /\\'
    const parts = highlightParts(text, '<img [a+b].* /\\')
    expect(parts.map(p => p.text).join('')).toBe(text)
    expect(parts.filter(p => p.highlight).map(p => p.text)).toEqual(['<img', '[a+b].*', '/\\'])
  })

  it('空查询和未命中时保留原文', () => {
    for (const q of ['', ' \n ', '未命中']) {
      expect(highlightParts('原文', q)).toEqual([{ text: '原文', highlight: false }])
    }
    expect(highlightParts('', '查询')).toEqual([])
  })
})

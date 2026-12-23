// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { extensions } from '../setup'
import { canonicalParagraph, paragraphDigestSync } from '../../domain/digest'
import { humanMarkdown } from '../../domain/markdown'
import { convertSelection } from './nodes'
import { renderMath } from './render'

let editor: Editor
beforeEach(() => {
  editor = new Editor({ extensions, content: '<p data-id="p1"></p>' })
})
afterEach(() => editor.destroy())

function type(text: string) {
  const view = editor.view
  const { from, to } = view.state.selection
  const insert = () => view.state.tr.insertText(text, from, to)
  if (!view.someProp('handleTextInput', handler => handler(view, from, to, text, insert))) view.dispatch(insert())
}

function typeKeys(text: string) {
  for (const key of text) type(key)
}

test('converts a typed block formula, moves the cursor to the trailing paragraph, and restores source on undo', () => {
  typeKeys('$$x^2$')
  expect(editor.state.doc.textContent).toBe('$$x^2$')
  type('$')
  expect(editor.getJSON().content![0]).toEqual({ type: 'blockMath', attrs: { latex: 'x^2' } })
  expect(editor.view.dom.querySelector('[data-math="blockMath"] .katex-display')).toBeTruthy()
  expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('$$x^2$$')
})

test('converts only complete paragraphs and preserves text after the cursor', () => {
  type('后文')
  editor.commands.setTextSelection(1)
  typeKeys('$$x$$')
  expect(editor.state.doc.textContent).toBe('$$x$$后文')
})

test('checks block formula size in UTF-8 bytes without truncating oversized input', () => {
  const latex = 'a' + ' '.repeat(16382) + 'b'
  type('$$' + latex + '$')
  type('$')
  expect(editor.state.doc.firstChild!.attrs.latex).toBe(latex)
  type('$$' + latex + 'c$')
  type('$')
  expect(editor.state.doc.lastChild!.textContent).toBe('$$' + latex + 'c$$')
})

test('renders adjacent inline formulas independently as they are typed', () => {
  typeKeys('$x$$y$')
  expect(editor.getJSON().content![0]!.content).toEqual([
    { type: 'inlineMath', attrs: { latex: 'x' } },
    { type: 'inlineMath', attrs: { latex: 'y' } },
  ])
  expect(editor.view.dom.querySelectorAll('[data-math="inlineMath"] .katex')).toHaveLength(2)
})

test.each(['$100', '\\$x$', '前缀$$x$$', '$$$$'])('preserves %s as typed', text => {
  typeKeys(text)
  expect(editor.state.doc.textContent).toBe(text)
  expect(editor.view.dom.querySelector('[data-math]')).toBeNull()
})

test('opens a separate editor after two dollar signs and a space and omits empty drafts from snapshots', () => {
  typeKeys('$$ ')
  expect(editor.view.dom.querySelector('textarea')?.value).toBe('')
  expect(editor.state.doc.textContent).toBe('$$')
  expect(editor.view.dom.querySelector('[data-math]')).toBeNull()
  editor.state.doc.check()
})

test.each(['inlineMath', 'blockMath'])('requires LaTeX for %s and enforces its UTF-8 byte limit', type => {
  const check = (latex: unknown) => {
    const formula = { type, attrs: latex === undefined ? {} : { latex } }
    const node = type === 'blockMath' ? formula : { type: 'paragraph', content: [formula] }
    editor.schema.nodeFromJSON({ type: 'doc', content: [node] }).check()
  }
  const limit = '中'.repeat(5461) + 'x'
  expect(() => check(limit)).not.toThrow()
  for (const value of [undefined, null, '', ' \t\n\u0085\u3000', 123, limit + 'x']) {
    expect(() => check(value)).toThrow()
  }
})

test('parses only validated data-latex and ignores the native latex attribute', () => {
  editor.commands.setContent('<p><span data-math="inlineMath" data-latex="x" latex="123"></span></p>' +
    '<div data-math="blockMath" data-latex="y" latex=" "></div>')
  editor.state.doc.check()
  expect(editor.state.doc.firstChild!.firstChild!.attrs.latex).toBe('x')
  expect(editor.state.doc.child(1).attrs.latex).toBe('y')
  editor.commands.setContent('<p><span data-math="inlineMath" data-latex=" "></span></p>' +
    '<div data-math="blockMath" data-latex="' + '中'.repeat(5462) + '"></div>')
  expect(editor.view.dom.querySelector('[data-math]')).toBeNull()
})

test('matches Go formula digests and Markdown', () => {
  const paragraph = { type: 'paragraph', content: [
    { type: 'text', text: '已知' }, { type: 'inlineMath', attrs: { latex: 'Q_i = \\int f(y)\\,dy' } }, { type: 'hardBreak' },
  ] }
  const block = { type: 'blockMath', attrs: { latex: 'a^2 + b^2' } }
  expect(canonicalParagraph(paragraph)).toBe('[["text","已知",[]],["inlineMath","Q_i = \\\\int f(y)\\\\,dy"],["hardBreak"]]')
  expect(paragraphDigestSync(paragraph)).toBe('sha256:3a96455b08184a5f10760961919690b09521209d4417e471ec1745955daf1122')
  expect(humanMarkdown('', { type: 'doc', content: [paragraph, block] }))
    .toBe('已知$Q_i = \\int f(y)\\,dy$  \n\n\n$$\na^2 + b^2\n$$')
})

test('converts closed formulas, restores source on undo, and skips currency and padded input', () => {
  type('价格 $100，$ x $ ')
  expect(editor.view.dom.querySelector('.katex')).toBeNull()
  type('$E=mc^2')
  type('$')
  expect(editor.view.dom.querySelector('.katex')).toBeTruthy()
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('价格 $100，$ x $ $E=mc^2$')
})

test('undoes selection conversion and edits independently and keeps bold marks off formulas', () => {
  type('A=x')
  editor.commands.setTextSelection({ from: 3, to: 4 })
  convertSelection(editor)
  editor.commands.setNodeSelection(3)
  const view = editor.view
  view.someProp('handleKeyDown', f => f(view, new KeyboardEvent('keydown', { key: 'Enter' })))
  const input = view.dom.querySelector('input')!
  input.value = 'x^2'
  input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
  expect(humanMarkdown('', editor.getJSON())).toBe('A=$x^2$')
  editor.commands.undo()
  expect(humanMarkdown('', editor.getJSON())).toBe('A=$x$')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('A=x')
  editor.commands.redo()
  editor.commands.selectAll()
  editor.commands.toggleBold()
  expect(editor.getJSON().content![0]!.content![1]!.marks).toBeUndefined()
})

test('blocks external formula imports and unsafe KaTeX extensions and keeps source on error', () => {
  editor.view.pasteHTML('<span data-math="inlineMath" data-latex="x">$x$</span><script>bad()</script>', new Event('paste') as ClipboardEvent)
  expect(editor.state.doc.textContent).toBe('$x$')
  expect(editor.view.dom.querySelector('[data-math],script')).toBeNull()
  const target = document.createElement('div')
  for (const latex of ['\\href{javascript:alert(1)}{x}', '\\includegraphics{https://example.org}', '\\htmlClass{danger}{x}']) {
    renderMath(target, latex, false)
    expect(target.querySelector('a,img,script,.danger')).toBeNull()
  }
  renderMath(target, '\\frac{', true)
  expect(target.textContent).toBe('\\frac{')
})

// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { humanMarkdown } from '../domain/markdown'
import { extensions } from './setup'

let editor: Editor
const event = () => new Event('paste') as ClipboardEvent
const origins = () => [...editor.view.dom.querySelectorAll('span[data-origin="external-paste"]')].map(n => n.textContent)
const markdown = () => humanMarkdown('', editor.getJSON())

beforeEach(() => {
  editor = new Editor({ extensions, content: '<p data-id="p1"></p>' })
})
afterEach(() => editor.destroy())

test('undoes external text paste separately and keeps adjacent typing unmarked', () => {
  editor.commands.insertContent('前')
  const before = editor.getJSON()
  editor.view.pasteText('外部', event())
  expect(origins()).toEqual(['外部'])
  expect(editor.getJSON().content![0]!.content![1]!.marks).toEqual([{ type: 'externalPaste' }])
  editor.commands.insertContent('后')
  expect(origins()).toEqual(['外部'])
  expect(markdown()).toBe('前外部后')
  editor.commands.undo()
  expect(markdown()).toBe('前外部')
  editor.commands.undo()
  expect(editor.getJSON()).toEqual(before)
  expect(origins()).toEqual([])
})

test('sanitizes external HTML and marks nested text except inline code and code blocks', () => {
  editor.view.pasteHTML('<p data-moling-copy="fake"><script>bad()</script><b onclick="bad()">粗体</b>' +
    '<a href="java&#x73;cript:bad()">链接</a><code>行内</code></p>' +
    '<blockquote><p>引用</p></blockquote><pre><code>代码块</code></pre><p>结束</p>', event())
  expect(origins()).toEqual(['粗体链接', '引用', '结束'])
  expect(editor.getHTML()).not.toMatch(/bad|script|onclick|href|data-moling-copy/i)
  expect(markdown()).toBe('**粗体**链接`行内`\n\n> 引用\n\n```\n代码块\n```\n\n结束')
  editor.commands.undo()
  expect(editor.isEmpty).toBe(true)
  expect(origins()).toEqual([])
})

test('preserves provenance within one editor and marks content pasted across editors', () => {
  editor.commands.insertContent('自写')
  editor.view.pasteText('粘贴', event())
  editor.commands.selectAll()
  const { dom } = editor.view.serializeForClipboard(editor.state.selection.content())
  editor.view.pasteHTML(dom.innerHTML, event())
  expect(markdown()).toBe('自写粘贴')
  expect(origins()).toEqual(['粘贴'])
  editor.destroy()
  editor = new Editor({ extensions })
  editor.view.pasteHTML(dom.innerHTML, event())
  expect(origins()).toEqual(['自写粘贴'])
})

test('skips provenance marks for plain text pasted into code blocks', () => {
  editor.commands.setCodeBlock()
  editor.view.pasteText('const x = 1', event())
  expect(editor.view.dom.querySelector('pre')?.textContent).toBe('const x = 1')
  expect(origins()).toEqual([])
})

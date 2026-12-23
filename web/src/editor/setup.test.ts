// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { closeHistory, redoDepth, undoDepth } from '@tiptap/pm/history'
import { afterEach, beforeEach, expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import { modes, type Mode } from '../domain/review'
import type { Run } from '../domain/document'
import { paragraphDigestSync } from '../domain/digest'
import { updateReview } from './reviewPlugin'
import { extensions } from './setup'

let editor: Editor
function switchMode(mode: Mode) {
  updateReview(editor, { mode, peek: false, runs: sample.runs as Run[] })
}

function pairs() {
  return [...editor.view.dom.querySelectorAll<HTMLElement>('[data-ai-widget]')].map(widget => [
    widget.previousElementSibling?.getAttribute('data-id'), widget.dataset.outputId,
    widget.textContent.includes('基于旧稿'),
  ])
}

const original = [['p1', 'a1', false], ['p3', 'a2', false]]

beforeEach(() => {
  editor = new Editor({ extensions, content: sample.humanDoc })
  switchMode('compare')
  expect(pairs()).toEqual(original)
})
afterEach(() => editor.destroy())

function ids() {
  const all = editor.getJSON().content!.map(node => node.attrs!.id)
  expect(all.every(Boolean)).toBe(true)
  expect(new Set(all).size).toBe(all.length)
  return all
}

test('拆段与并段后撤销、重做均保留原 ID', () => {
  editor.commands.setTextSelection(6)
  editor.commands.splitBlock()
  const split = ids()
  expect(pairs()).toEqual([['p1', 'a1', true], original[1]])
  expect(split).toEqual(['p1', expect.any(String), 'p2', 'p3'])
  editor.view.dispatch(closeHistory(editor.state.tr))
  editor.commands.joinBackward()
  expect(pairs()).toEqual(original)
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
  editor.commands.undo()
  expect(ids()).toEqual(split)
  editor.commands.undo()
  expect(pairs()).toEqual(original)
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
  editor.commands.redo()
  expect(ids()).toEqual(split)
  editor.commands.redo()
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
})

test('事务移动重复段落不按文本重配，撤销恢复旧顺序', () => {
  const { tr, doc } = editor.state
  const first = doc.firstChild!
  tr.delete(0, first.nodeSize)
  editor.view.dispatch(tr.insert(tr.doc.content.size, first))
  expect(ids()).toEqual(['p2', 'p3', 'p1'])
  expect(pairs()).toEqual(original.toReversed())
  editor.commands.undo()
  expect(pairs()).toEqual(original)
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
})

test('重复段落粘贴生成新 ID，过滤脚本、事件与危险协议', () => {
  const html = '<p data-id="p1" onclick="x()"><script>bad()</script><b>重复</b></p>' +
    '<p data-id="p1"><a href="jav&#x61;script:x()">重复</a><img src="x" onerror="x()"></p>' +
    '<p><a href="https://example.org/">正常</a></p>'
  editor.commands.setTextSelection(3)
  editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  expect(ids()).toHaveLength(5)
  expect(pairs()).toEqual([['p1', 'a1', true], original[1]])
  expect(editor.getHTML()).toContain('https://example.org/')
  expect(editor.getHTML()).not.toMatch(/script|onclick|onerror|bad/i)
  editor.commands.undo()
  expect(pairs()).toEqual(original)
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
})

test('五种模式仅更新视图，保持版本、正文、选区、撤销和重做记录', () => {
  let revisions = 0
  editor.on('update', () => { revisions++ })
  editor.commands.setTextSelection(5)
  editor.commands.insertContent('人工编辑')
  editor.view.dispatch(closeHistory(editor.state.tr))
  editor.commands.insertContent('后续修改')
  editor.commands.undo()
  editor.commands.setTextSelection({ from: 3, to: 8 })
  const { doc, selection } = editor.state
  const version = revisions
  const before = editor.getJSON().content!.map(paragraphDigestSync)
  for (const mode of [...modes, 'compare'] as const) {
    switchMode(mode)
    expect(editor.state.doc).toBe(doc)
    expect(editor.getJSON().content!.map(paragraphDigestSync)).toEqual(before)
    expect(editor.state.selection.eq(selection)).toBe(true)
    expect(revisions).toBe(version)
    expect([undoDepth(editor.state), redoDepth(editor.state)]).toEqual([1, 1])
    expect(pairs()).toHaveLength(mode.endsWith('-only') ? 0 : 2)
  }
  editor.commands.undo()
  expect(editor.getJSON()).toEqual(sample.humanDoc)
  expect(pairs()).toEqual(original)
})

test('收起期间润色立即隐藏并退出交互，清理后保持正文与撤销记录', () => {
  editor.commands.insertContent('测试')
  const { doc, selection } = editor.state
  const depth = undoDepth(editor.state)
  const original = editor.view.dom.querySelector<HTMLElement>('[data-ai-widget]')!
  expect(original.getAttribute('aria-label')).toBe('AI 润色')
  expect(original.textContent).not.toMatch(/^AI/)
  updateReview(editor, { mode: 'human-only', peek: false, runs: sample.runs as Run[], closing: true })
  expect(original.inert).toBe(true)
  expect(original.getAttribute('aria-hidden')).toBe('true')
  switchMode('human-only')
  expect(pairs()).toEqual([])
  expect(editor.state.doc).toBe(doc)
  expect(editor.state.selection.eq(selection)).toBe(true)
  expect(undoDepth(editor.state)).toBe(depth)
})

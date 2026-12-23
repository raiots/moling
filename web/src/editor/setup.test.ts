// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { DOMParser } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { afterEach, beforeEach, expect, test } from 'vitest'
import sample from '../../../fixtures/sample.json'
import { extensions, sanitizePaste } from './setup'

let editor: Editor
beforeEach(() => {
  editor = new Editor({ extensions, content: sample.humanDoc, editorProps: { transformPastedHTML: sanitizePaste } })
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
  expect(split).toEqual(['p1', expect.any(String), 'p2', 'p3'])
  editor.view.dispatch(closeHistory(editor.state.tr))
  editor.commands.joinBackward()
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
  editor.commands.undo()
  expect(ids()).toEqual(split)
  editor.commands.undo()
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
  editor.commands.undo()
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
})

test('重复段落粘贴生成新 ID，过滤脚本、事件与危险协议', () => {
  const html = '<p data-id="p1" onclick="x()"><script>bad()</script><b>重复</b></p>' +
    '<p data-id="p1"><a href="jav&#x61;script:x()">重复</a><img src="x" onerror="x()"></p>' +
    '<p><a href="https://example.org/">正常</a></p>'
  expect(sanitizePaste(html)).not.toMatch(/script|onclick|onerror|bad|data-id/i)
  editor.commands.setTextSelection(3)
  const container = document.createElement('div')
  container.innerHTML = sanitizePaste(html)
  const slice = DOMParser.fromSchema(editor.schema).parseSlice(container)
  editor.view.dispatch(editor.state.tr.replaceSelection(slice).setMeta('paste', true))
  expect(ids()).toHaveLength(5)
  expect(editor.getHTML()).toContain('https://example.org/')
  expect(editor.getHTML()).not.toMatch(/script|onclick|onerror|bad/i)
  editor.commands.undo()
  expect(ids()).toEqual(['p1', 'p2', 'p3'])
})

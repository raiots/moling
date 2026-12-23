import StarterKit from '@tiptap/starter-kit'
import UniqueID from '@tiptap/extension-unique-id'
import type { Editor, JSONContent } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import { ExternalPaste } from './externalPaste'
import { BlockMath, InlineMath } from './math/nodes'
import { isSafeHref } from '../domain/links'
import { ReviewPlugin } from './reviewPlugin'

export const extensions = [
  ReviewPlugin,
  InlineMath, BlockMath,
  ExternalPaste,
  StarterKit.configure({
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: isSafeHref },
  }),
  UniqueID.configure({ types: ['paragraph'], attributeName: 'id' }),
]

export function loadEditor(editor: Editor, content: JSONContent, navigate: boolean) {
  const { schema, plugins } = editor.state
  // 文档切换须同时清空上篇文稿的历史与插件状态。
  const doc = schema.nodeFromJSON(content)
  doc.check()
  editor.view.updateState(EditorState.create({ doc, plugins }))
  if (!navigate) return
  editor.commands.focus('start', { scrollIntoView: false })
  window.scrollTo(0, 0)
}

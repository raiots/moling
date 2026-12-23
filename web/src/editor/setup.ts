import StarterKit from '@tiptap/starter-kit'
import UniqueID from '@tiptap/extension-unique-id'
import type { Editor, JSONContent } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import DOMPurify from 'dompurify'
import { isSafeHref } from '../domain/links'
import { ReviewPlugin } from './reviewPlugin'

export const extensions = [
  ReviewPlugin,
  StarterKit.configure({
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: isSafeHref },
  }),
  UniqueID.configure({ types: ['paragraph'], attributeName: 'id' }),
]

export function sanitizePaste(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike',
      'a', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    ALLOWED_ATTR: ['href', 'title', 'start', 'type'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM: true,
  })
  if (!fragment) return ''
  fragment.querySelectorAll('[href]').forEach(element => {
    if (!isSafeHref(element.getAttribute('href'))) element.removeAttribute('href')
  })
  fragment.querySelectorAll('ol[start]').forEach(list => {
    if (!/^-?\d+$/u.test(list.getAttribute('start')!)) list.removeAttribute('start')
  })
  return fragment.innerHTML
}

export function loadEditor(editor: Editor, content: JSONContent) {
  const { schema, plugins } = editor.state
  // 文档切换须同时清空上篇文稿的历史与插件状态。
  const doc = schema.nodeFromJSON(content)
  doc.check()
  editor.view.updateState(EditorState.create({ doc, plugins }))
  editor.commands.focus('start', { scrollIntoView: false })
  window.scrollTo(0, 0)
}

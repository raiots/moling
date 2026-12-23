import { Mark } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { DOMSerializer, Fragment, Slice, type Mark as ProseMirrorMark, type Node } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { randomId } from '../domain/id'
import { sanitizePaste } from './sanitizePaste'

function addOrigin(content: Fragment, origin: ProseMirrorMark): Fragment {
  const children: Node[] = []
  content.forEach(node => {
    if (node.isText && !node.marks.some(mark => mark.type.spec.code)) {
      children.push(node.mark(origin.addToSet(node.marks)))
    } else if (!node.isLeaf && !node.type.spec.code) {
      children.push(node.copy(addOrigin(node.content, origin)))
    } else {
      children.push(node)
    }
  })
  return Fragment.from(children)
}

export const ExternalPaste = Mark.create({
  name: 'externalPaste',
  inclusive: false,
  keepOnSplit: false,
  parseHTML: () => [{ tag: 'span[data-origin="external-paste"]' }],
  renderHTML: () => ['span', { 'data-origin': 'external-paste', title: '外部粘贴' }, 0],
  addProseMirrorPlugins() {
    const session = randomId()
    const serializer = DOMSerializer.fromSchema(this.editor.schema)
    const origin = this.type.create()
    let internal = false
    class ClipboardSerializer extends DOMSerializer {
      override serializeFragment(...args: Parameters<DOMSerializer['serializeFragment']>) {
        const fragment = super.serializeFragment(...args)
        if (!args[2]) fragment.firstElementChild?.setAttribute('data-moling-copy', session)
        return fragment
      }
    }
    return [new Plugin({
      props: {
        clipboardSerializer: new ClipboardSerializer(serializer.nodes, serializer.marks),
        transformPastedHTML(html) {
          const fragment = sanitizePaste(html)
          internal = !!fragment.querySelector(`[data-moling-copy="${session}"]`)
          if (!internal) fragment.querySelectorAll('[data-origin]').forEach(el => el.removeAttribute('data-origin'))
          if (!internal) fragment.querySelectorAll('[data-math]').forEach(el => el.removeAttribute('data-math'))
          return fragment.innerHTML
        },
        transformPasted(slice, view) {
          const skip = internal || view.dragging || view.state.selection.$from.parent.type.spec.code
          internal = false
          if (skip) return slice
          return new Slice(addOrigin(slice.content, origin), slice.openStart, slice.openEnd)
        },
        handlePaste(view) {
          view.dispatch(closeHistory(view.state.tr))
          return false
        },
      },
    })]
  },
  onTransaction({ editor, transaction }) {
    if (transaction.getMeta('paste')) editor.view.dispatch(closeHistory(editor.state.tr))
  },
})

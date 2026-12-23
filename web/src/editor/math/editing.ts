import { closeHistory } from '@tiptap/pm/history'
import type { Node, ResolvedPos } from '@tiptap/pm/model'
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { mathPanel } from './panel'
import styles from './Math.module.css'

const key = new PluginKey<DecorationSet>('mathEditing')
const isMath = (node: Node) => ['inlineMath', 'blockMath'].includes(node.type.name)

function open(view: EditorView, pos: number, node: Node) {
  if (!view.editable) return false
  const block = node.type.name !== 'inlineMath'
  const creating = node.type.name === 'paragraph'
  const end = pos + node.nodeSize
  const panel = mathPanel(block, node.attrs.latex ?? '', (latex, focus) => {
    const { tr, schema } = view.state
    tr.setMeta(key, DecorationSet.empty)
    if (latex !== null && latex !== node.attrs.latex) {
      closeHistory(tr)
      if (latex) {
        const type = block ? schema.nodes.blockMath! : schema.nodes.inlineMath!
        tr.replaceWith(pos, end, type.create({ latex }))
      } else if (creating) tr.delete(pos + 1, end - 1)
      else tr.delete(pos, end)
      tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos + (latex || creating ? 1 : 0), tr.doc.content.size))))
    }
    view.dispatch(tr)
    if (tr.docChanged) {
      const after = closeHistory(view.state.tr)
      // TrailingNode 在前一事务结束时才补入文末的可输入段落。
      if (creating && latex) after.setSelection(Selection.near(after.doc.resolve(pos + 1)))
      view.dispatch(after)
    }
    if (focus) view.focus()
  })
  const decorations = [Decoration.widget(pos, panel.box, {
    side: -1, stopEvent: () => true, ignoreSelection: true, destroy: panel.destroy,
  })]
  if (block) decorations.push(Decoration.node(pos, end, { class: styles.hidden! }))
  view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decorations)))
  panel.mount(view.nodeDOM(pos) as HTMLElement)
  return true
}

export function canReplaceParagraph($end: ResolvedPos) {
  const node = $end.parent
  if (node.type.name !== 'paragraph' || $end.parentOffset !== node.content.size ||
      node.content.size !== node.textContent.length) return false
  const index = $end.index(-1)
  return $end.node(-1).canReplaceWith(index, index + 1, node.type.schema.nodes.blockMath!)
}

function startBlock(view: EditorView, text: string) {
  const { empty, $from } = view.state.selection
  const node = $from.parent
  if (!empty || node.content.size > 2 || node.textContent + text !== '$$ ' || !canReplaceParagraph($from)) return false
  return open(view, $from.before(), node)
}

export function mathEditing() {
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, previous) => tr.getMeta(key) ?? (tr.docChanged ? DecorationSet.empty : previous),
    },
    appendTransaction(transactions, _, state) {
      if (!transactions.some(tr => tr.docChanged)) return
      const tr = state.tr
      state.doc.descendants((node, pos) => {
        if (node.type.name === 'inlineMath' && node.marks.length) tr.removeMark(pos, pos + 1)
      })
      if (tr.docChanged) return tr
    },
    props: {
      decorations: state => key.getState(state),
      handleClickOn: (view, _, node, pos, __, direct) => direct && isMath(node) && open(view, pos, node),
      handleTextInput: (view, _, __, text) => text.endsWith(' ') && !view.composing && startBlock(view, text),
      handleKeyDown(view, event) {
        if (event.key !== 'Enter' || event.isComposing || view.composing) return false
        const selection = view.state.selection
        if (selection instanceof NodeSelection && isMath(selection.node)) return open(view, selection.from, selection.node)
        return startBlock(view, ' ')
      },
    },
  })
}

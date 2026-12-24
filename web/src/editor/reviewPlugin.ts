import { Extension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Run } from '../domain/document'
import { canEdit, projectAiOnly, type Mode, type PolishOutput } from '../domain/review'
import styles from '../review/Review.module.css'
import { renderPolish } from '../review/polishBlock'

type Settings = { mode: Mode; runs: Run[]; closing?: boolean; readOnly?: boolean }
type State = Settings & { decorations: DecorationSet; unlinked: PolishOutput[] }
const key = new PluginKey<State>('polish')

function hidePolish(block: HTMLElement, hidden: boolean) {
  block.inert = hidden
  if (hidden) block.setAttribute('aria-hidden', 'true')
  else block.removeAttribute('aria-hidden')
}

function widget(at: number, output: PolishOutput, hidden: boolean) {
  return Decoration.widget(at, view => {
    const block = document.createElement('div')
    renderPolish(block, output, view.state.schema)
    block.dataset.aiWidget = 'true'
    block.contentEditable = 'false'
    hidePolish(block, hidden)
    return block
  }, {
    key: JSON.stringify(output),
    side: output.position === 'before' || output.position === 'end' ? 3 : output.position === 'after' ? 2 : 1,
    stopEvent: () => true,
    ignoreSelection: true,
  })
}

function decorate(doc: Node, { mode, runs, closing }: Settings) {
  if (!runs.length || (mode !== 'compare' && !closing)) return { decorations: DecorationSet.empty, unlinked: [] }
  const unlinked: PolishOutput[] = []
  const decorations: Decoration[] = []
  const ranges = new Map<string, { from: number; to: number }>()
  const deletions = new Set<string>()
  doc.forEach((node, offset) => {
    if (node.type.name === 'paragraph') ranges.set(node.attrs.id, { from: offset, to: offset + node.nodeSize })
  })
  for (const output of projectAiOnly(doc.toJSON(), runs)) {
    if (output.position === 'end') {
      decorations.push(widget(doc.content.size, output, !!closing))
      continue
    }
    const id = output.sourceId
    const range = id && ranges.get(id)
    if (!range || !id) {
      unlinked.push(output)
      continue
    }
    if (output.status === 'fresh' && !closing) {
      if (output.action === 'delete') deletions.add(id)
      if (output.action === 'replace') deletions.delete(id)
    }
    decorations.push(widget(output.position === 'before' ? range.from : range.to, output, !!closing))
  }
  for (const id of deletions) {
    const { from, to } = ranges.get(id)!
    const last = doc.nodeAt(from)?.lastChild?.text
    const trailing = last?.match(/[。，、；：！？]?\s*$/u)?.[0].length ?? 0
    const end = to - 1 - trailing
    decorations.push(Decoration.node(from, to, { class: styles.deleted! }))
    if (end > from + 1) decorations.push(Decoration.inline(from + 1, end, { class: styles.strike! }))
  }
  return { decorations: DecorationSet.create(doc, decorations), unlinked }
}

export const ReviewPlugin = Extension.create({
  name: 'polish',
  dispatchTransaction({ transaction, next }) {
    // 仅改动末块时允许 StarterKit 补段，避免阅读或编辑其他段落时改写稿尾。
    if (!transaction.docChanged || transaction.before.lastChild === transaction.doc.lastChild) {
      transaction.setMeta('skipTrailingNode', true)
    }
    next(transaction)
  },
  addProseMirrorPlugins() {
    return [new Plugin<State>({
      key,
      state: {
        init: () => ({ mode: 'human-only', runs: [], decorations: DecorationSet.empty, unlinked: [] }),
        apply(tr, previous) {
          const settings: Settings | undefined = tr.getMeta(key)
          if (!settings && !tr.docChanged) return previous
          const current = settings ?? previous
          return { ...current, ...decorate(tr.doc, current) }
        },
      },
      props: {
        editable: state => {
          const settings = key.getState(state)!
          return !settings.readOnly && canEdit(settings.mode)
        },
        decorations: state => key.getState(state)!.decorations,
      },
    })]
  },
})

export function updateReview(editor: Editor, settings: Settings) {
  editor.view.dispatch(editor.state.tr.setMeta(key, settings).setMeta('addToHistory', false))
  editor.view.dom.querySelectorAll<HTMLElement>('[data-ai-widget]').forEach(block => hidePolish(block, !!settings.closing))
}

export function unlinkedOutputs(editor: Editor) {
  return key.getState(editor.state)?.unlinked ?? []
}

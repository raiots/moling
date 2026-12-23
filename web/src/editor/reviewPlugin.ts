import { Extension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Run } from '../domain/document'
import { canEdit, projectAiOnly, type Mode, type PolishOutput } from '../domain/review'
import { renderPolish } from '../review/polishBlock'

type Settings = { mode: Mode; runs: Run[]; peek: boolean; closing?: boolean; readOnly?: boolean }
type State = Settings & { decorations: DecorationSet; unlinked: number }
const key = new PluginKey<State>('polish')

function hidePolish(block: HTMLElement, hidden: boolean) {
  block.inert = hidden
  if (hidden) block.setAttribute('aria-hidden', 'true')
  else block.removeAttribute('aria-hidden')
}

function widget(at: number, output: PolishOutput, hidden: boolean) {
  return Decoration.widget(at, () => {
    const block = document.createElement('div')
    renderPolish(block, output)
    block.dataset.aiWidget = 'true'
    block.contentEditable = 'false'
    hidePolish(block, hidden)
    return block
  }, {
    key: JSON.stringify(output),
    side: 1,
    stopEvent: () => true,
    ignoreSelection: true,
  })
}

function decorate(doc: Node, { mode, runs, peek, closing }: Settings) {
  if (mode === 'human-only' && !closing || mode === 'ai-only') return { decorations: DecorationSet.empty, unlinked: 0 }
  let unlinked = 0
  const decorations: Decoration[] = []
  const ends = new Map<string, number>()
  doc.forEach((node, offset) => {
    const end = offset + node.nodeSize
    if (node.type.name === 'paragraph') ends.set(node.attrs.id, end)
    if (mode === 'focus-ai' && !peek) {
      decorations.push(Decoration.node(offset, end, { 'aria-hidden': 'true' }))
    }
  })
  if (runs.length) {
    for (const output of projectAiOnly(doc.toJSON(), runs)) {
      const end = output.sourceId && ends.get(output.sourceId)
      if (end) decorations.push(widget(end, output, !!closing || mode === 'focus-human' && !peek))
      else unlinked++
    }
  }
  return { decorations: DecorationSet.create(doc, decorations), unlinked }
}

export const ReviewPlugin = Extension.create({
  name: 'polish',
  addProseMirrorPlugins() {
    return [new Plugin<State>({
      key,
      state: {
        init: () => ({ mode: 'human-only', runs: [], peek: false, decorations: DecorationSet.empty, unlinked: 0 }),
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
  // 透视时复用装饰节点，保留过渡动画与旧版展开状态。
  const hidden = settings.closing || settings.mode === 'focus-human' && !settings.peek
  editor.view.dom.querySelectorAll<HTMLElement>('[data-ai-widget]').forEach(block => hidePolish(block, hidden))
}

export function unlinkedCount(editor: Editor) {
  return key.getState(editor.state)?.unlinked ?? 0
}

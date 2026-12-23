import { InputRule, Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { canReplaceParagraph, mathEditing } from './editing'
import { renderMath, withinLimit } from './render'
import styles from './Math.module.css'

function validLatex(value: unknown): value is string {
  return typeof value === 'string' && /\P{White_Space}/u.test(value) && withinLimit(value)
}

function validateLatex(value: unknown) {
  if (!validLatex(value)) throw new RangeError('公式源码须为非空字符串，长度上限为 16 KiB')
}

function formula(block: boolean) {
  const name = block ? 'blockMath' : 'inlineMath'
  const tag = block ? 'div' : 'span'
  const source = (latex: string) => block ? '$$\n' + latex + '\n$$' : '$' + latex + '$'
  return Node.create({
    name,
    priority: block ? 90 : 1100,
    group: block ? 'block' : 'inline',
    inline: !block,
    atom: true,
    marks: '',
    addAttributes: () => ({
      latex: { default: undefined, isRequired: true, validate: validateLatex, parseHTML: () => null },
    }),
    parseHTML: () => [{
      tag: tag + '[data-math="' + name + '"]',
      getAttrs(element) {
        const latex = element.getAttribute('data-latex')
        return validLatex(latex) ? { latex } : false
      },
    }],
    renderHTML: ({ node }) => [tag, { 'data-math': name, 'data-latex': node.attrs.latex }, source(node.attrs.latex)],
    renderText: ({ node }) => source(node.attrs.latex),
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement(tag)
        dom.dataset.math = name
        dom.className = block ? styles.block! : styles.inline!
        dom.contentEditable = 'false'
        dom.title = '编辑公式'
        renderMath(dom, node.attrs.latex, block)
        return { dom, ignoreMutation: () => true }
      }
    },
    addProseMirrorPlugins() {
      return block ? [] : [mathEditing()]
    },
    addInputRules() {
      if (block) return [new InputRule({
        find: /\$\$$/,
        handler: ({ state, range }) => {
          const $end = state.doc.resolve(range.to)
          if (!canReplaceParagraph($end)) return null
          const latex = /^\$\$([^\s$](?:[^$]*[^\s$])?)\$\$$/.exec($end.parent.textContent)?.[1]
          if (!validLatex(latex)) return null
          const pos = $end.before()
          const tr = state.tr.replaceWith(pos, $end.after(), this.type.create({ latex }))
          if (pos + 1 === tr.doc.content.size) tr.insert(pos + 1, state.schema.nodes.paragraph!.create())
          tr.setSelection(Selection.near(tr.doc.resolve(pos + 1)))
        },
      })]
      return [new InputRule({
        find: /\$([^\s$](?:[^$\n]*[^\s$])?)\$$/,
        handler: ({ state, range, match }) => {
          const before = state.doc.resolve(range.from).nodeBefore
          const latex = match[1]!
          if (before?.text?.match(/[\\$]$/) || !validLatex(latex)) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }))
        },
      })]
    },
  })
}

export const InlineMath = formula(false)
export const BlockMath = formula(true)

export function selectedLatex({ $from, $to }: Selection) {
  if (!$from.sameParent($to) || $from.parent.type.spec.code) return
  const text = $from.parent.textBetween($from.parentOffset, $to.parentOffset, '', '\ufffc')
  if (!text.includes('\ufffc') && validLatex(text)) return text
}

export function convertSelection(editor: Editor) {
  const { tr, selection, schema } = editor.state
  const latex = selectedLatex(selection)
  if (!latex) return
  tr.replaceWith(selection.from, selection.to, schema.nodes.inlineMath!.create({ latex }))
  tr.setSelection(TextSelection.create(tr.doc, selection.from + 1))
  editor.view.dispatch(closeHistory(tr))
  editor.view.dispatch(closeHistory(editor.state.tr))
  editor.view.focus()
}

import type { JSONContent } from '@tiptap/core'
import { DOMSerializer, type Schema } from '@tiptap/pm/model'
import { renderMath } from '../editor/math/render'
import styles from '../editor/math/Math.module.css'

export function renderBlock(schema: Schema, block: JSONContent) {
  const serializer = DOMSerializer.fromSchema(schema)
  const element = serializer.serializeNode(schema.nodeFromJSON(block)) as HTMLElement
  element.removeAttribute('data-id')
  for (const node of element.querySelectorAll('[data-id]')) node.removeAttribute('data-id')
  const formulas = element.hasAttribute('data-math') ? [element] : element.querySelectorAll<HTMLElement>('[data-math]')
  for (const formula of formulas) {
    const display = formula.dataset.math === 'blockMath'
    formula.className = display ? styles.block! : styles.inline!
    renderMath(formula, formula.dataset.latex!, display)
  }
  return element
}

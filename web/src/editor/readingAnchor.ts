import type { Editor } from '@tiptap/core'

export function outputKey(node: HTMLElement) {
  const { runId, groupId, outputId } = node.dataset
  return runId && groupId ? JSON.stringify([runId, groupId, outputId]) : undefined
}

function row(element: Element, index?: number) {
  const node = element as HTMLElement
  return { node, index, id: node.dataset.id ?? node.dataset.sourceId, output: outputKey(node) }
}

function blocks(editor: Editor) {
  const { dom } = editor.view
  if (dom.closest('article')?.hidden) {
    const outputs = dom.closest('main')!.querySelectorAll<HTMLElement>('[data-merged-block]')
    return Array.from(outputs, node => row(node, node.dataset.origin === 'human' ? Number(node.dataset.blockIndex) : undefined))
  }
  let index = 0
  return Array.from(dom.children, node => row(node, node.hasAttribute('data-ai-widget') ? undefined : index++))
}

function layoutTop(node: HTMLElement) {
  const page = node.closest('article, section')
  const transform = page && getComputedStyle(page).transform
  const shift = transform && transform !== 'none' ? new DOMMatrix(transform).m42 : 0
  return node.getBoundingClientRect().top - shift
}

export function rememberPosition(editor: Editor) {
  const { selection } = editor.state
  const rows = blocks(editor)
  const top = document.querySelector('header')!.getBoundingClientRect().bottom
  const visible = (row: typeof rows[number]) => {
    const rect = row.node.getBoundingClientRect()
    return rect.bottom > top && rect.top < innerHeight
  }
  const id = selection.$head.depth && selection.$head.node(1).attrs.id
  const cursor = id && rows.find(row => row.id === id && !row.output)
  const anchor = cursor && visible(cursor) ? cursor : rows.find(visible)
  const y = anchor && layoutTop(anchor.node)
  const order = new Map<string, number>()
  for (const node of editor.view.dom.children) {
    const id = node.getAttribute('data-id')
    if (id) order.set(id, order.size)
  }
  return (restoreSelection = true) => {
    if (restoreSelection && !selection.eq(editor.state.selection) && selection.$from.doc === editor.state.doc) {
      editor.view.dispatch(editor.state.tr.setSelection(selection).setMeta('addToHistory', false))
    }
    if (!anchor || y === undefined) return
    if (anchor.node.isConnected && !anchor.node.closest('[hidden]')) {
      window.scrollBy(0, layoutTop(anchor.node) - y)
      return
    }
    const targets = blocks(editor)
    let target = targets.find(row => row.node === anchor.node || (anchor.output && row.output === anchor.output))
    if (!target && !anchor.id && anchor.index !== undefined) {
      target = targets.find(row => row.index === anchor.index && !row.output)
    }
    if (!target && anchor.id) {
      const index = order.get(anchor.id)
      if (index === undefined) return
      let nearest = Infinity
      for (const row of targets) {
        const position = row.id && order.get(row.id)
        if (typeof position !== 'number') continue
        const distance = Math.abs(position - index)
        if (distance >= nearest) continue
        target = row
        nearest = distance
        if (!distance) break
      }
    }
    if (target) window.scrollBy(0, layoutTop(target.node) - y)
  }
}

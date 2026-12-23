import type { PolishOutput } from '../domain/review'
import styles from './Review.module.css'

export function polishBlock(output: PolishOutput) {
  const block = document.createElement('div')
  block.className = styles.polish!
  block.dataset.groupId = output.groupId
  block.dataset.outputId = output.id
  if (output.sourceId) block.dataset.sourceId = output.sourceId
  const label = document.createElement('span')
  label.className = styles.label!
  label.textContent = 'AI'
  const text = document.createElement('div')
  text.textContent = output.text
  block.append(label, text)
  if (output.status === 'fresh') return block

  const note = document.createElement('div')
  note.className = styles.note!
  block.append(note)
  if (output.status !== 'stale') {
    note.textContent = '待重新关联'
    return block
  }

  const badge = document.createElement('span')
  badge.textContent = '基于旧稿'
  const button = document.createElement('button')
  button.type = 'button'
  const old = document.createElement('div')
  old.textContent = output.snapshotText ?? ''
  function expand(open: boolean) {
    old.hidden = !open
    button.textContent = open ? '收起旧版' : '查看旧版'
    button.setAttribute('aria-expanded', String(open))
  }
  expand(false)
  button.onclick = () => expand(!!old.hidden)
  note.append(badge, button, old)
  return block
}

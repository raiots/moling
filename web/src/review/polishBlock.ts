import type { PolishOutput } from '../domain/review'
import styles from './Review.module.css'

export function renderPolish(block: HTMLDivElement, output: PolishOutput) {
  block.className = styles.polish!
  block.dataset.runId = output.runId
  block.dataset.groupId = output.groupId
  block.dataset.outputId = output.id
  if (output.sourceId) block.dataset.sourceId = output.sourceId
  block.setAttribute('role', 'group')
  block.setAttribute('aria-label', 'AI 润色')
  const inner = document.createElement('div')
  inner.className = styles.inner!
  const text = document.createElement('div')
  text.textContent = output.text
  inner.append(text)
  if (output.action === 'delete') {
    block.dataset.action = 'delete'
    if (output.reason) {
      const reason = document.createElement('div')
      reason.className = styles.reason!
      reason.textContent = output.reason
      inner.append(reason)
    }
  }
  block.append(inner)
  if (output.status === 'fresh') return

  const note = document.createElement('div')
  note.className = styles.note!
  inner.append(note)
  if (output.status !== 'stale') {
    note.textContent = '待重新关联'
    return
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
  note.append(badge, ' · ', button, old)
}

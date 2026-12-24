import type { Schema } from '@tiptap/pm/model'
import { diffText } from '../domain/diff'
import { renderBlock } from './renderBlock'
import type { PolishOutput } from '../domain/review'
import styles from './Review.module.css'

export function renderPolish(block: HTMLDivElement, output: PolishOutput, schema?: Schema) {
  block.className = styles.polish!
  block.dataset.runId = output.runId
  block.dataset.groupId = output.groupId
  block.dataset.outputId = output.id
  if (output.sourceId) block.dataset.sourceId = output.sourceId
  block.setAttribute('role', 'group')
  const generated = output.runId === 'ai-draft-1'
  const label = output.action === 'insert' ? generated ? 'AI 生成' : 'AI 续写' : 'AI 润色'
  block.setAttribute('aria-label', label)
  block.dataset.action = output.action
  const inner = document.createElement('div')
  inner.className = styles.inner!
  const text = document.createElement('div')
  if (output.action === 'replace') {
    for (const part of diffText(output.snapshotText ?? '', output.text)) {
      if (part.type === 'equal') text.append(part.text)
      else {
        const span = document.createElement(part.type)
        span.textContent = part.text
        text.append(span)
      }
    }
  } else if (output.action === 'insert') {
    if (output.first) {
      const caption = document.createElement('span')
      caption.className = styles.caption!
      caption.textContent = label
      inner.append(caption)
    }
    if (schema && output.block) text.append(renderBlock(schema, output.block))
    else text.textContent = output.text
  } else text.textContent = output.text
  inner.append(text)
  if (output.action === 'delete' && output.reason) {
    const reason = document.createElement('div')
    reason.className = styles.reason!
    reason.textContent = output.reason
    inner.append(reason)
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

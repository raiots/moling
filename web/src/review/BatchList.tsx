import { useState } from 'react'
import type { BatchAction, ChangeSet } from '../data/changesets'
import { HttpError } from '../data/client'
import type { Summary } from '../domain/document'
import { pageTitle } from '../domain/tree'
import { timestamp } from '../domain/timeline'
import styles from './AiReview.module.css'

export type BatchProps = {
  changes: ChangeSet[]
  docs: Summary[]
  busy: boolean
  onReview: (id: string, action: BatchAction) => Promise<void>
}

const status = { pending: '待审批', approved: '已批准', dismissed: '已驳回', reverted: '已回滚' }

function descriptions(change: ChangeSet, docs: Summary[]) {
  const names = new Map([...change.preview, ...docs].map(d => [d.docId, pageTitle(d)]))
  const created = new Map(change.operations.filter(op => op.tempId).map(op => [op.tempId, op.title]))
  return change.operations.map(op => {
    const name = op.title ?? names.get(op.docId!) ?? '未找到文稿'
    if (op.op === 'archive') return '归档「' + name + '」及其子页面'
    const target = op.parentTempId ? created.get(op.parentTempId) : op.parentId ? names.get(op.parentId) : '根目录'
    const position = op.index === undefined ? '' : '第 ' + (op.index + 1) + ' 位'
    return (op.op === 'move' ? '移动' : '新建') + '「' + name + '」至「' + (target ?? '位置已变更') + '」' + position
  })
}

function actorLabel(actor: string) {
  if (actor === 'human:owner') return '本人'
  return (actor.startsWith('agent:') ? 'AI' : '客户端') + ' · ' + actor.slice(-8)
}

function Batch({ change, docs, busy, onReview }: Omit<BatchProps, 'changes'> & { change: ChangeSet }) {
  const [error, setError] = useState('')
  async function review(action: BatchAction) {
    setError('')
    try {
      await onReview(change.id, action)
    } catch (reason) {
      if (reason instanceof HttpError && reason.status === 412 && reason.docId) {
        const conflict = [...docs, ...change.preview].find(doc => doc.docId === reason.docId)
        setError('「' + (conflict ? pageTitle(conflict) : reason.docId) + '」已变更，无法回滚。')
        return
      }
      setError(reason instanceof Error ? reason.message : '操作失败，请重试')
    }
  }
  return <article className={styles.entry} aria-busy={busy}>
    <h2>{change.title}</h2>
    <div className={styles.meta}>
      <span>{actorLabel(change.actor)}</span>
      <time dateTime={change.createdAt}>{timestamp(change.createdAt)}</time>
      <span>{status[change.status]}</span>
    </div>
    {change.reason && <p className={styles.suggestion}>{change.reason}</p>}
    <ol className={styles.operations}>{descriptions(change, docs).map((text, i) => <li key={i}>{text}</li>)}</ol>
    {error && <p className={styles.notice} role="alert">{error}</p>}
    {change.status === 'pending' && <div className={styles.actions}>
      <button disabled={busy} className={styles.primary} onClick={() => review('approve')}>整批批准</button>
      <button disabled={busy} onClick={() => review('dismiss')}>驳回</button>
    </div>}
    {change.status === 'approved' && <div className={styles.actions}>
      <button disabled={busy} onClick={() => review('revert')}>一键回滚</button>
    </div>}
  </article>
}

export function BatchList({ title, changes, ...props }: BatchProps & { title: string }) {
  if (!changes.length) return null
  return <>
    <h2 className={styles.section}>{title}</h2>
    {changes.map(change => <Batch key={change.id} change={change} {...props} />)}
  </>
}

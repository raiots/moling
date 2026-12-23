import * as Menu from '@radix-ui/react-dropdown-menu'
import { useMemo, useState } from 'react'
import layout from '../app/App.module.css'
import { partitionAiDocs, reviewTargets } from '../domain/aiReview'
import type { DocId, Summary } from '../domain/document'
import { timestamp } from '../domain/timeline'
import { pageTitle } from '../domain/tree'
import styles from './AiReview.module.css'

export type AiReviewProps = {
  docs: Summary[]
  busyId?: DocId | null
  notice?: string
  onOpen: (id: DocId) => void
  onApprove: (doc: Summary, parentId?: DocId | null) => Promise<void> | void
  onArchive: (doc: Summary) => Promise<void> | void
}

type ProposalProps = Pick<AiReviewProps, 'onApprove' | 'onArchive'> & {
  doc: Summary
  targets: ReturnType<typeof reviewTargets>
  busy: boolean
}

function Proposal({ doc, targets, busy, onApprove, onArchive }: ProposalProps) {
  const valid = targets.has(doc.proposedParentId)
  const label = targets.label(doc.proposedParentId)
  return <>
    <div className={styles.suggestion}>
      {valid ? <>建议放入「{label}」</> : label}
      {doc.proposedReason && <p>{doc.proposedReason}</p>}
    </div>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={busy || !valid}
        onClick={() => onApprove(doc, doc.proposedParentId)}>确认放入</button>
      <Menu.Root>
        <Menu.Trigger disabled={busy}>改选位置</Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className={layout.menu} align="end" sideOffset={4} collisionPadding={8}>
            {targets.options.map(({ id, label }) =>
              <Menu.Item key={id ?? ''} disabled={busy} onSelect={() => onApprove(doc, id)}>{label}</Menu.Item>)}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <button type="button" disabled={busy} onClick={() => onArchive(doc)}>忽略</button>
    </div>
  </>
}

export function AiReviewView({ docs, busyId, notice, onOpen, onApprove, onArchive }: AiReviewProps) {
  const [reviewing, setReviewing] = useState(true)
  const { pending, approved } = useMemo(() => partitionAiDocs(docs), [docs])
  const targets = useMemo(() => reviewTargets(docs), [docs])
  const items = reviewing ? pending : approved
  return <section className={styles.view} aria-label="AI 审阅">
    <h1>AI 审阅</h1>
    <div className={styles.filters} role="group" aria-label="审阅列表">
      <button type="button" aria-pressed={reviewing} onClick={() => setReviewing(true)}>
        待确认（{pending.length}）
      </button>
      <button type="button" aria-pressed={!reviewing} onClick={() => setReviewing(false)}>
        AI 与协作（{approved.length}）
      </button>
    </div>
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {!items.length && <p className={styles.empty}>
      {reviewing ? '当前没有待确认的 AI 提案' : '当前没有 AI 与协作文稿'}
    </p>}
    {items.map(doc => {
      const busy = busyId === doc.docId
      const date = reviewing ? doc.createdAt : doc.updatedAt
      return <article key={doc.docId} className={styles.entry} aria-busy={busy}>
        <a className={styles.open} href={'?doc=' + encodeURIComponent(doc.docId)} onClick={event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onOpen(doc.docId)
        }}>
          <h2>{pageTitle(doc)}</h2>
          <div className={styles.meta}>
            <span>{reviewing ? 'AI 生成' : doc.authorship === 'ai' ? 'AI' : '人机协作'}</span>
            <time dateTime={date}>{timestamp(date)}</time>
            {!reviewing && <span>{doc.kind === 'memo' ? '随记' : targets.label(doc.parentId)}</span>}
          </div>
          {doc.excerpt && <p className={styles.excerpt}>{doc.excerpt}</p>}
        </a>
        {reviewing && <Proposal doc={doc} targets={targets} busy={busy}
          onApprove={onApprove} onArchive={onArchive} />}
      </article>
    })}
  </section>
}

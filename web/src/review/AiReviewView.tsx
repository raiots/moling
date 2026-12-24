import * as Menu from '@radix-ui/react-dropdown-menu'
import { useMemo } from 'react'
import layout from '../app/App.module.css'
import { pendingProposals, reviewTargets } from '../domain/aiReview'
import type { DocId, Summary } from '../domain/document'
import { timestamp } from '../domain/timeline'
import { pageTitle } from '../domain/tree'
import { BatchList, type BatchProps } from './BatchList'
import styles from './AiReview.module.css'

export type AiReviewProps = BatchProps & {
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

export function AiReviewView({ docs, changes, onReview, busy, notice, onOpen, onApprove, onArchive }: AiReviewProps) {
  const batches = changes.filter(c => c.status === 'pending')
  const history = changes.filter(c => c.status !== 'pending')
  const pending = useMemo(() => pendingProposals(docs), [docs])
  const targets = useMemo(() => reviewTargets(docs), [docs])
  return <section className={styles.view} aria-labelledby="review-title">
    <h1 id="review-title">审稿箱</h1>
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    <BatchList title="待审批变更" docs={docs} changes={batches} busy={busy} onReview={onReview} />
    {!pending.length && !batches.length && <p className={styles.empty}>当前没有待审文稿</p>}
    {!!batches.length && !!pending.length && <h2 className={styles.section}>待审文稿</h2>}
    {pending.map(doc =>
      <article key={doc.docId} className={styles.entry} aria-busy={busy}>
        <a className={styles.open} href={'?doc=' + encodeURIComponent(doc.docId)} onClick={event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onOpen(doc.docId)
        }}>
          <h2>{pageTitle(doc)}</h2>
          <div className={styles.meta}>
            <span>{doc.authorship === 'mixed' ? '人机协作' : 'AI 生成'}</span>
            <time dateTime={doc.createdAt}>{timestamp(doc.createdAt)}</time>
          </div>
          {doc.excerpt && <p className={styles.excerpt}>{doc.excerpt}</p>}
        </a>
        <Proposal doc={doc} targets={targets} busy={busy}
          onApprove={onApprove} onArchive={onArchive} />
      </article>
    )}
    <BatchList title="已处理记录" docs={docs} changes={history} busy={busy} onReview={onReview} />
  </section>
}

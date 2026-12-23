import { memo, useRef, useState, type RefObject } from 'react'
import type { WritingSession } from '../data/session'
import type { Summary } from '../domain/document'
import { buildTree, isDescendant, pageTitle, pendingInbox, suggestedTitle } from '../domain/tree'
import { TreeItem, type TreeActions } from './TreeItem'
import { useTreeDrag } from './useTreeDrag'
import styles from './Directory.module.css'

type Props = {
  panel: RefObject<HTMLDialogElement | null>
  session: WritingSession
  docs: Summary[]
  memos: boolean
  active: string
  busy: boolean
  notice: string
  desktop: boolean
  close: () => void
  onDismiss: () => void
}

export const DirectoryPanel = memo(function DirectoryPanel(props: Props) {
  const { panel, session, docs, active, busy, notice, desktop, close, onDismiss, memos } = props
  const confirm = useRef<HTMLDialogElement>(null)
  const [deleting, setDeleting] = useState<{ id: string; title: string; count: number; version: string }>()
  const [collapsed, setCollapsed] = useState<string[]>([])
  const parent = docs.find(doc => doc.docId === active)?.parentId
  const [lastParent, setLastParent] = useState(parent)
  if (lastParent !== parent) {
    setLastParent(parent)
    setCollapsed(collapsed.filter(id => !isDescendant(docs, id, active)))
  }
  const inbox = pendingInbox(docs)
  const count = docs.filter(d => d.kind === 'memo' && d.reviewStatus !== 'pending' && d.reviewStatus !== 'archived').length
  function reveal(parent: string | null) {
    if (parent) setCollapsed(ids => ids.filter(id => id !== parent && !isDescendant(docs, id, parent)))
  }
  function dismissDrawer() {
    if (panel.current?.matches(':modal')) panel.current.close()
  }
  function open(id: string) {
    dismissDrawer()
    void session.open(id)
  }
  function switchTab(timeline: boolean) {
    dismissDrawer()
    void (timeline ? session.showTimeline() : session.openManuscript())
  }
  const drag = useTreeDrag(docs, session, reveal)
  const actions: TreeActions = {
    active, panel, collapsed, open, drag, busy,
    archive: id => {
      dismissDrawer()
      void session.directory({ type: 'archive', id })
    },
    remove: async node => {
      await session.save()
      const { library, status, composing } = session.get()
      const target = library.docs.find(doc => doc.docId === node.docId)
      if (!target || status !== '已保存' || composing || !panel.current?.open) return
      const count = library.docs.filter(doc => isDescendant(library.docs, node.docId, doc.docId)).length
      setDeleting({ id: node.docId, title: pageTitle(target), count, version: library.treeVersion })
      confirm.current?.showModal()
    },
    toggle: id => collapsed.includes(id) ? reveal(id) : setCollapsed([...collapsed, id]),
    create: parentId => {
      reveal(parentId)
      dismissDrawer()
      void session.directory({ type: 'create', parentId })
    },
  }
  return <dialog open={desktop} ref={panel} className={styles.directory} aria-label="文稿目录" onClose={event => { if (event.target === event.currentTarget) onDismiss() }}
    onClick={event => {
      if (event.target === event.currentTarget && event.clientX > event.currentTarget.getBoundingClientRect().right) {
        event.currentTarget.close()
      }
    }}>
    <div className={styles.top}>
      <div role="tablist" aria-label="内容类型" onKeyDown={e => {
        if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return
        e.preventDefault()
        e.currentTarget.querySelector<HTMLButtonElement>('[aria-selected=false]')?.focus()
        switchTab(!memos)
      }}>
        <button role="tab" tabIndex={memos ? -1 : 0} aria-selected={!memos} onClick={() => switchTab(false)}>文稿</button>
        <button role="tab" tabIndex={memos ? 0 : -1} aria-selected={memos} onClick={() => switchTab(true)}>随记 · {count}</button>
      </div>
      <button aria-label="关闭目录" onClick={close}>×</button>
    </div>
    {notice && <div role="alert" className={styles.notice}>{notice}</div>}
    <div role="tabpanel">
      {inbox.length > 0 && <details className={styles.inbox} open>
        <summary>AI 收件箱 · {inbox.length}</summary>
        {inbox.map(doc => <div key={doc.docId} className={styles.proposal}>
          <a href={'?doc=' + doc.docId} aria-current={doc.docId === active} onClick={e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return
            e.preventDefault()
            open(doc.docId)
          }}>
            <span>{pageTitle(doc)}</span> <small>AI</small>
            <div>建议放入 · {suggestedTitle(docs, doc)}</div>
          </a>
          <button disabled={busy} onClick={() => {
            reveal(doc.proposedParentId)
            void session.directory({ type: 'approve', id: doc.docId })
          }}>确认</button>
        </div>)}
      </details>}
      <nav aria-label="文稿">
        <div className={styles.heading}>文稿
          <button aria-label="新建一级页面" title="新建一级页面" disabled={busy} onClick={() => actions.create(null)}>+</button>
        </div>
        {buildTree(docs).map(node => <TreeItem key={node.docId} node={node} actions={actions} />)}
        <div className={styles.root} aria-hidden={!drag.source} {...drag.events(null)}>移至根目录</div>
      </nav>
    </div>
    <dialog ref={confirm} className={styles.confirm} aria-labelledby="delete-title" aria-describedby="delete-info">
      <h2 id="delete-title">删除页面</h2>
      <p id="delete-info">将删除「{deleting?.title}」和其中的 {deleting?.count} 个子页面。删除后不可恢复。</p>
      <div>
        <button onClick={() => confirm.current?.close()}>取消</button>
        <button disabled={busy} onClick={() => {
          if (!deleting) return
          confirm.current?.close()
          dismissDrawer()
          void session.directory({ type: 'delete', id: deleting.id, version: deleting.version })
        }}>删除页面</button>
      </div>
    </dialog>
  </dialog>
})

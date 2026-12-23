import { memo, useState, type RefObject } from 'react'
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
  active: string
  busy: boolean
  notice: string
  setExpanded: (open: boolean) => void
}

export const DirectoryPanel = memo(function DirectoryPanel(props: Props) {
  const { panel, session, docs, active, busy, notice, setExpanded } = props
  const [memos, setMemos] = useState(false)
  const [collapsed, setCollapsed] = useState<string[]>([])
  const parent = docs.find(doc => doc.docId === active)?.parentId
  const [lastParent, setLastParent] = useState(parent)
  if (lastParent !== parent) {
    setLastParent(parent)
    setCollapsed(collapsed.filter(id => !isDescendant(docs, id, active)))
  }
  const inbox = pendingInbox(docs)
  const count = docs.filter(d => d.kind === 'memo').length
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
  const drag = useTreeDrag(docs, session, reveal)
  const actions: TreeActions = {
    docs, active, panel, collapsed, open, drag, busy,
    toggle: id => collapsed.includes(id) ? reveal(id) : setCollapsed([...collapsed, id]),
    create: parentId => {
      reveal(parentId)
      dismissDrawer()
      void session.directory({ type: 'create', parentId })
    },
  }
  return <dialog ref={panel} className={styles.directory} aria-label="文稿目录" onClose={() => setExpanded(false)}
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
        setMemos(!memos)
      }}>
        <button role="tab" tabIndex={memos ? -1 : 0} aria-selected={!memos} onClick={() => setMemos(false)}>文稿</button>
        <button role="tab" tabIndex={memos ? 0 : -1} aria-selected={memos} onClick={() => setMemos(true)}>随记 · {count}</button>
      </div>
      <button aria-label="关闭目录" onClick={() => panel.current?.close()}>×</button>
    </div>
    {notice && <div role="alert" className={styles.notice}>{notice}</div>}
    {memos ? <div role="tabpanel" className={styles.notice}>随记时间流即将开放</div> : <div role="tabpanel">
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
    </div>}
  </dialog>
})

import { memo, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { WritingSession } from '../data/session'
import type { View } from '../data/writingState'
import { views } from './views'
import type { Summary } from '../domain/document'
import { buildTree, isDescendant, lineage, pageTitle, pendingInbox } from '../domain/tree'
import { TreeItem, type TreeActions } from './TreeItem'
import { useTreeDrag } from './useTreeDrag'
import styles from './Directory.module.css'

type Props = {
  panel: RefObject<HTMLDialogElement | null>
  session: WritingSession
  docs: Summary[]
  view: View
  active: string
  busy: boolean
  notice: string
  desktop: boolean
  close: () => void
  onDismiss: () => void
}

export const DirectoryPanel = memo(function DirectoryPanel(props: Props) {
  const { panel, session, docs, active, busy, notice, desktop, close, onDismiss, view } = props
  const confirm = useRef<HTMLDialogElement>(null)
  const [deleting, setDeleting] = useState<{ id: string; title: string; count: number; version: string }>()
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [previous, setPrevious] = useState({ docs, active, approved: '' })
  if (previous.docs !== docs || previous.active !== active) {
    const pendingIds = new Set(pendingInbox(previous.docs).map(d => d.docId))
    const approved = docs.find(d => d.reviewStatus === 'approved' && pendingIds.has(d.docId))?.docId ?? ''
    setPrevious({ docs, active, approved })
    const parent = docs.find(d => d.docId === active)?.parentId
    const moved = previous.docs.find(d => d.docId === active)?.parentId !== parent
    const target = approved || (moved || previous.active !== active ? active : '')
    if (target) {
      const ancestors = lineage(docs, target)?.slice(0, -1) ?? []
      setCollapsed(collapsed.filter(id => !ancestors.some(d => d.docId === id)))
    }
  }
  useLayoutEffect(() => {
    if (!previous.approved) return
    const row = panel.current?.querySelector('[data-page="' + CSS.escape(previous.approved) + '"]')
    row?.scrollIntoView({ block: 'nearest' })
  }, [panel, previous.approved])
  const pending = pendingInbox(docs).length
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
  const counts = { search: null, timeline: count, ai: pending || null }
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
      <strong>Moling</strong>
      <button aria-label="关闭目录" title="收起目录" onClick={close}>
        <svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" fill="none" strokeWidth="1.6" aria-hidden>
          <path d="m11 6-6 6 6 6m7-12-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
    <nav aria-label="视图" className={styles.views}>
      {(['search', 'timeline', 'ai'] as const).map(key => {
        const { label, path } = views[key]
        return <button key={key} aria-label={label} aria-current={view === key ? 'page' : undefined}
          title={key === 'search' ? '搜索 (Ctrl / ⌘ + Shift + K)' : undefined}
          onClick={() => {
            dismissDrawer()
            void session.show(key)
          }}>
          <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={path} />
          </svg>
          {label}
          {counts[key] !== null && <span>{counts[key]}</span>}
        </button>
      })}
    </nav>
    {notice && <div role="alert" className={styles.notice}>{notice}</div>}
    <nav aria-label="文稿" className={styles.pages}>
      <div className={styles.heading}>文稿
        <button aria-label="新建一级页面" title="新建一级页面" disabled={busy} onClick={() => actions.create(null)}>+</button>
      </div>
      {buildTree(docs).map(node => <TreeItem key={node.docId} node={node} actions={actions} />)}
      <div className={styles.root} aria-hidden={!drag.source} {...drag.events(null)}>移至根目录</div>
    </nav>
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

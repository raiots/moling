import { memo, useLayoutEffect, useState, type RefObject } from 'react'
import type { WritingSession } from '../data/session'
import type { View } from '../data/writingState'
import { views } from './views'
import type { Summary } from '../domain/document'
import { buildTree, isDescendant, lineage, pendingInbox } from '../domain/tree'
import { TreeItem, type TreeActions } from './TreeItem'
import { useTreeDrag } from './useTreeDrag'
import styles from './Directory.module.css'

type Props = {
  panel: RefObject<HTMLDialogElement | null>
  button: RefObject<HTMLButtonElement | null>
  session: WritingSession
  docs: Summary[]
  view: View
  active: string
  busy: boolean
  notice: string
  desktop: boolean
  expanded: boolean
  toggle: () => void
  onDismiss: () => void
}

export function DirectoryToggle({ button, expanded, toggle }: Pick<Props, 'button' | 'expanded' | 'toggle'>) {
  return <button ref={button} aria-label="文稿目录" aria-expanded={expanded} onClick={toggle}
    title={expanded ? '收起目录 (Ctrl / ⌘ + \\)' : '展开目录 (Ctrl / ⌘ + \\)'}>
    <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" fill="none" strokeWidth="1.6" aria-hidden>
      <rect x="2.8" y="4" width="18.4" height="16" rx="2.2" /><path d="M9 4v16" />
    </svg>
  </button>
}

export const DirectoryPanel = memo(function DirectoryPanel(props: Props) {
  const { panel, session, docs, active, busy, notice, desktop, expanded, toggle, onDismiss, view } = props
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
  function open(id: string) {
    onDismiss()
    void session.open(id)
  }
  const counts = { search: null, timeline: count, ai: pending || null, settings: null }
  const drag = useTreeDrag(docs, session, reveal)
  const actions: TreeActions = {
    active, panel, collapsed, open, drag, busy,
    archive: id => {
      onDismiss()
      void session.directory({ type: 'archive', id })
    },
    toggle: id => collapsed.includes(id) ? reveal(id) : setCollapsed([...collapsed, id]),
    create: parentId => {
      reveal(parentId)
      onDismiss()
      void session.directory({ type: 'create', parentId })
    },
  }
  function viewButton(key: Exclude<View, 'doc'>) {
    const { label, path } = views[key]
    return <button key={key} aria-label={label} aria-current={view === key ? 'page' : undefined}
      title={key === 'search' ? '搜索 (Ctrl / ⌘ + Shift + K)' : undefined}
      onClick={() => {
        onDismiss()
        void session.show(key)
      }}>
      <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" fill="none"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
      {label}
      {counts[key] !== null && <span>{counts[key]}</span>}
    </button>
  }
  return <dialog open={desktop} ref={panel} className={styles.directory} aria-label="文稿目录"
    onCancel={event => {
      event.preventDefault()
      toggle()
    }}
    onClick={event => {
      if (event.target === event.currentTarget && event.clientX > event.currentTarget.getBoundingClientRect().right) {
        onDismiss()
      }
    }}>
    <div className={styles.top}>
      <strong>Moling</strong>
      {expanded && <DirectoryToggle button={props.button} expanded toggle={toggle} />}
    </div>
    <nav aria-label="视图" className={styles.views}>
      {(['search', 'timeline', 'ai'] as const).map(viewButton)}
    </nav>
    {notice && <div role="alert" className={styles.notice}>{notice}</div>}
    <nav aria-label="文稿" className={styles.pages}>
      <div className={styles.heading}>文稿
        <button aria-label="新建一级页面" title="新建一级页面" disabled={busy} onClick={() => actions.create(null)}>+</button>
      </div>
      {buildTree(docs).map(node => <TreeItem key={node.docId} node={node} actions={actions} />)}
      <div className={styles.root} aria-hidden={!drag.source} {...drag.events(null)}>移至根目录</div>
    </nav>
    <div className={styles.views + ' ' + styles.bottom}>{viewButton('settings')}</div>
  </dialog>
})

import { useState, type RefObject } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { pageTitle, type TreeNode } from '../domain/tree'
import { BookIcon } from './BookIcon'
import type { useTreeDrag } from './useTreeDrag'
import layout from './App.module.css'
import styles from './Directory.module.css'

export type TreeActions = {
  treeVersion: string
  archive: (id: string, version: string) => void
  active: string
  panel: RefObject<HTMLDialogElement | null>
  collapsed: string[]
  open: (id: string) => void
  toggle: (id: string) => void
  create: (id: string | null) => void
  drag: ReturnType<typeof useTreeDrag>
  busy: boolean
}
type Props = { node: TreeNode; actions: TreeActions }

function PageMenu({ node, actions }: Props) {
  const [version, setVersion] = useState<string>()
  const id = node.docId
  const label = pageTitle(node)
  const child = node.depth < 3
  const create = () => actions.create(id)
  return <div className={styles.actions}>
    {child && <button aria-label={'新建子页 · ' + label} title="新建子页" disabled={actions.busy} onClick={create}>+</button>}
    <Menu.Root modal={false} open={!!version} onOpenChange={open => setVersion(open ? actions.treeVersion : undefined)}>
      <Menu.Trigger aria-label={'页面菜单 · ' + label} title="页面菜单" disabled={actions.busy}>⋯</Menu.Trigger>
      {version && <Menu.Portal container={actions.panel.current}>
        <Menu.Content className={layout.menu + ' ' + layout.single} align="end" collisionPadding={8}>
          <Menu.Item onSelect={() => actions.archive(id, version)}>归档页面</Menu.Item>
        </Menu.Content>
      </Menu.Portal>}
    </Menu.Root>
  </div>
}

export function TreeItem({ node, actions }: Props) {
  const { docId, depth, authorship, children } = node
  const hasChildren = children.length > 0
  const expanded = !actions.collapsed.includes(docId)
  const title = pageTitle(node)
  const icon = depth === 1 ? <BookIcon open={hasChildren && expanded} /> : hasChildren &&
    <svg aria-hidden className={styles.chevron} width="14" height="14" viewBox="0 0 14 14"
      fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 3l4 4-4 4" />
    </svg>
  return <>
    <div className={styles.row} data-depth={depth} data-page={docId} data-authorship={authorship}
      draggable={!actions.busy} {...actions.drag.events(docId)}>
      {hasChildren ? <button aria-expanded={expanded} aria-label={(expanded ? '收起 ' : '展开 ') + title}
        onClick={() => actions.toggle(docId)} className={styles.arrow}>{icon}</button> : <span className={styles.arrow}>{icon}</span>}
      <a title={title} href={'?doc=' + docId} draggable={false} aria-current={actions.active === docId}
        onClick={event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey) return
          event.preventDefault()
          actions.open(docId)
        }}>{title}</a>
      {authorship === 'ai' && <small>AI</small>}
      <PageMenu node={node} actions={actions} />
    </div>
    {expanded && children.map(child => <TreeItem key={child.docId} node={child} actions={actions} />)}
  </>
}

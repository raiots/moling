import { useState, type RefObject } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { Summary } from '../domain/document'
import { pageTitle, validMoveTargets, type TreeNode } from '../domain/tree'
import type { useTreeDrag } from './useTreeDrag'
import layout from './App.module.css'
import styles from './Directory.module.css'

export type TreeActions = {
  docs: Summary[]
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
  const [open, setOpen] = useState(false)
  const id = node.docId
  const label = pageTitle(node)
  const child = node.depth < 3
  const create = () => actions.create(id)
  return <div className={styles.actions}>
    {child && <button aria-label={'新建子页 · ' + label} title="新建子页" disabled={actions.busy} onClick={create}>+</button>}
    <Menu.Root modal={false} open={open} onOpenChange={setOpen}>
      <Menu.Trigger aria-label={'页面菜单 · ' + label} title="页面菜单" disabled={actions.busy}>⋯</Menu.Trigger>
      {open && <Menu.Portal container={actions.panel.current}>
        <Menu.Content className={layout.menu} align="end" collisionPadding={8}>
          {child && <Menu.Item onSelect={create}>新建子页</Menu.Item>}
          <Menu.Sub>
            <Menu.SubTrigger>移动到… <span>›</span></Menu.SubTrigger>
            <Menu.Portal container={actions.panel.current}>
              <Menu.SubContent className={layout.menu} collisionPadding={8}>
                {validMoveTargets(actions.docs, id).map(t =>
                  <Menu.Item key={t.id ?? ''} onSelect={() => actions.drag.move(id, t.id, 'inside')}>
                    {t.label}{node.parentId === t.id && <span aria-hidden>✓</span>}
                  </Menu.Item>)}
              </Menu.SubContent>
            </Menu.Portal>
          </Menu.Sub>
        </Menu.Content>
      </Menu.Portal>}
    </Menu.Root>
  </div>
}

export function TreeItem({ node, actions }: Props) {
  const { docId, depth, authorship, children } = node
  const expanded = !actions.collapsed.includes(docId)
  const title = pageTitle(node)
  return <>
    <div className={styles.row} data-depth={depth} data-page={docId} data-authorship={authorship}
      draggable={!actions.busy} {...actions.drag.events(docId)}>
      {children.length ? <button aria-expanded={expanded} aria-label={(expanded ? '收起 ' : '展开 ') + title}
        onClick={() => actions.toggle(docId)} className={styles.arrow}>›</button> : <span className={styles.arrow} />}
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

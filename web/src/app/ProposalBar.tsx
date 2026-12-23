import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import { destinationOptions, suggestedTitle } from '../domain/tree'
import layout from './App.module.css'
import styles from './Metadata.module.css'

type Props = { session: WritingSession; state: ReturnType<WritingSession['get']> }

export function ProposalBar({ session, state }: Props) {
  const { source, busy, library: { docs } } = state
  const id = source.docId
  const approve = (parentId?: string | null) => session.directory({ type: 'approve', id, parentId })
  return <aside className={styles.proposal}>
    <div>AI 提案 · 建议放入「{suggestedTitle(docs, source)}」{source.proposedParentId && '下'}</div>
    {source.proposedReason && <p>{source.proposedReason}</p>}
    <button disabled={busy} onClick={() => approve()}>确认放入</button>
    <Menu.Root>
      <Menu.Trigger disabled={busy}>改选位置</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={layout.menu} align="start" collisionPadding={8}>
          {destinationOptions(docs).map(t =>
            <Menu.Item key={t.id ?? ''} onSelect={() => approve(t.id)}>{t.label}</Menu.Item>)}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
    <button disabled={busy} onClick={() => session.directory({ type: 'archive', id })}>忽略</button>
  </aside>
}

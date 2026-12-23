import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import type { State } from '../data/writingState'
import type { Summary } from '../domain/document'
import { filterTimeline, memoFilter, timestamp } from '../domain/timeline'
import layout from './App.module.css'
import styles from './Metadata.module.css'

type Props = { session: WritingSession; state: State; editable: boolean }

export function AddCitation({ session, state }: Omit<Props, 'editable'>) {
  return <Menu.Root>
    <Menu.Trigger>+ 引用随记</Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className={layout.menu} align="start" collisionPadding={8}>
        <Choices session={session} state={state} />
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}

function Choices({ session, state }: Omit<Props, 'editable'>) {
  const { citations } = state.draft
  const available = filterTimeline(state.library.docs, memoFilter).filter(memo => !citations.includes(memo.docId))
  if (!available.length) return <Menu.Label>暂无可添加的随记</Menu.Label>
  return available.map(memo => <Menu.Item key={memo.docId} className={styles.option}
    onSelect={() => session.change({ citations: [...citations, memo.docId] })}>
    <div><time dateTime={memo.createdAt}>{timestamp(memo.createdAt)}</time>
      <div>{memo.excerpt || '空白随记'}</div>
    </div>
  </Menu.Item>)
}

export function CitationsBar({ session, state, editable, memos }: Props & { memos: Summary[] }) {
  const { citations } = state.draft
  return <section className={styles.citations} aria-label="引用随记">
    {memos.map(memo => <div key={memo.docId} className={styles.citation}>
      <div className={styles.details}>
        <time dateTime={memo.createdAt}>{timestamp(memo.createdAt)}</time>
        {memo.tags.map(tag => <span key={tag}>#{tag}</span>)}
        <button onClick={() => session.open(memo.docId)}>查看原随记</button>
        {editable && <button onClick={() => session.change({
          citations: citations.filter(id => id !== memo.docId),
        })}>移除引用</button>}
      </div>
      {memo.excerpt || '空白随记'}
    </div>)}
  </section>
}

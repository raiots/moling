import { useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import type { State } from '../data/writingState'
import { collectTags, filterTimeline, memoFilter, timestamp } from '../domain/timeline'
import { docBreadcrumb, pageTitle } from '../domain/tree'
import { MemoComposer, useMemoComposer } from './MemoComposer'
import { MemoBody } from './MemoBody'
import layout from '../app/App.module.css'
import styles from './Timeline.module.css'

type FilterProps<T extends string> = {
  label: string
  options: Record<T, string>
  value: T
  change: (value: T) => void
}

function Filter<T extends string>({ label, options, value, change }: FilterProps<T>) {
  return <Menu.Root modal={false}>
    <Menu.Trigger aria-label={label} className={styles.trigger}>
      {options[value]}
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden stroke="currentColor"
        strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 5l4 4 4-4" />
      </svg>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className={layout.menu + ' ' + styles.options} align="start" sideOffset={6} collisionPadding={8}>
        <Menu.RadioGroup value={value} onValueChange={key => change(key as T)}>
          {(Object.keys(options) as T[]).map(key => <Menu.RadioItem key={key} value={key}>
            {options[key]}<Menu.ItemIndicator aria-hidden>✓</Menu.ItemIndicator>
          </Menu.RadioItem>)}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}

export function TimelineView({ session, state }: { session: WritingSession; state: State }) {
  const composer = useMemoComposer(session, state.view === 'timeline')
  const [filter, setFilter] = useState(memoFilter)
  const { library: { docs }, busy, view } = state
  if (view !== 'timeline') return null
  const tags = collectTags(docs, filter.kind)
  if (filter.tag && !tags.includes(filter.tag)) setFilter({ ...filter, tag: null })
  const items = filterTimeline(docs, filter)
  function toggle(tag: string) {
    setFilter({ ...filter, tag: filter.tag === tag ? null : tag })
  }
  return <div className={styles.stream}>
    <MemoComposer composer={composer} busy={busy} published={() => {
      setFilter(memoFilter)
      window.scrollTo(0, 0)
    }} />
    <div className={styles.filters}>
      <Filter label="类型筛选" value={filter.kind} options={{ memo: '仅随记', doc: '仅文稿', all: '全部' }}
        change={kind => setFilter({ ...filter, kind, tag: null })} />
      <Filter label="来源筛选" value={filter.authorship} options={{ all: '全部来源', human: '人类', ai: 'AI', mixed: '人机协作' }}
        change={authorship => setFilter({ ...filter, authorship })} />
      <div role="group" aria-label="标签筛选" className={styles.tags}>
        {tags.map(tag => <button key={tag} aria-pressed={filter.tag === tag} onClick={() => toggle(tag)}>#{tag}</button>)}
      </div>
    </div>
    {!items.length && <p className={styles.empty}>暂无符合条件的内容</p>}
    {items.map(doc => {
      const { docId, kind, createdAt, authorship } = doc
      const parents = kind === 'doc' ? docBreadcrumb(docs, docId) : []
      const editing = composer.source?.docId === docId
      return <article key={docId} className={styles.entry} tabIndex={kind === 'memo' ? 0 : undefined}
        data-editing={editing || undefined} aria-keyshortcuts={kind === 'memo' ? 'Enter' : undefined}
        onDoubleClick={event => {
          if (kind === 'memo' && !(event.target as Element).closest('button')) void composer.start(docId)
        }}
        onKeyDown={event => {
          if (kind === 'memo' && event.target === event.currentTarget && event.key === 'Enter' && !event.repeat) {
            event.preventDefault()
            void composer.start(docId)
          }
        }}>
        <div className={styles.line}>
          <time dateTime={createdAt}>{timestamp(createdAt)}</time>
          {kind === 'doc' && <span>文稿</span>}
          {authorship !== 'human' && <span>{authorship === 'ai' ? 'AI' : '人机协作'}</span>}
          {kind === 'memo' && <button className={styles.archive} disabled={busy || composer.loading}
            onClick={async () => {
              const target = editing && composer.source ? composer.source : doc
              if (await session.archiveMemo(target) && editing) composer.cancel()
            }}>归档</button>}
        </div>
        {kind === 'memo' ? <MemoBody key={doc.revision} memo={doc} active={filter.tag} toggle={toggle} />
          : <a className={styles.doc} aria-label={[...parents, pageTitle(doc)].join(' / ')}
            href={'?doc=' + docId} onClick={e => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) return
              e.preventDefault()
              void session.open(docId)
            }}>
            {parents.length > 0 && <small>{parents.join(' / ')}</small>}
            <strong>{pageTitle(doc)}</strong>
            {doc.excerpt && <span>{doc.excerpt}</span>}
          </a>}
      </article>
    })}
  </div>
}

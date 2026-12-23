import { useState } from 'react'
import type { WritingSession } from '../data/session'
import type { State } from '../data/writingState'
import { collectTags, filterTimeline, memoFilter, resolveCitations, timestamp, type TimelineFilter } from '../domain/timeline'
import { docBreadcrumb, pageTitle } from '../domain/tree'
import { MemoComposer, type MemoDraft } from './MemoComposer'
import { MemoBody } from './MemoBody'
import styles from './Timeline.module.css'

export function TimelineView({ session, state }: { session: WritingSession; state: State }) {
  const [draft, setDraft] = useState<MemoDraft>({ text: '', manual: [] })
  const [filter, setFilter] = useState(memoFilter)
  const [selected, setSelected] = useState<string[]>([])
  const { library: { docs }, busy, timeline } = state
  if (!timeline) return null
  const items = filterTimeline(docs, filter)
  const tags = collectTags(docs, filter.kind)
  function toggle(tag: string) {
    setFilter({ ...filter, tag: filter.tag === tag ? null : tag })
  }
  function select(id: string) {
    setSelected(selected.includes(id) ? selected.filter(i => i !== id) : [...selected, id])
  }
  async function write() {
    const memos = resolveCitations(docs, selected)
    const tags = [...new Set(memos.flatMap(m => m.tags))]
    const ok = await session.publish({ kind: 'doc', parentId: null, title: '', citations: selected, tags })
    if (ok) setSelected([])
  }
  return <div className={styles.stream}>
    <MemoComposer draft={draft} change={setDraft} session={session} busy={busy} published={() => {
      setFilter(memoFilter)
      window.scrollTo(0, 0)
    }} />
    <div className={styles.filters}>
      <select aria-label="类型筛选" value={filter.kind} onChange={e =>
        setFilter({ ...filter, kind: e.target.value as TimelineFilter['kind'], tag: null })}>
        <option value="memo">仅随记</option>
        <option value="doc">仅文稿</option>
        <option value="all">全部</option>
      </select>
      <select aria-label="来源筛选" value={filter.authorship} onChange={e =>
        setFilter({ ...filter, authorship: e.target.value as TimelineFilter['authorship'] })}>
        <option value="all">全部来源</option>
        <option value="human">人类</option>
        <option value="ai">AI</option>
        <option value="mixed">人机协作</option>
      </select>
      <div role="group" aria-label="标签筛选" className={styles.tags}>
        {tags.map(tag => <button key={tag} aria-pressed={filter.tag === tag} onClick={() => toggle(tag)}>#{tag}</button>)}
      </div>
    </div>
    {!items.length && <p className={styles.empty}>暂无符合条件的内容</p>}
    {items.map(doc => {
      const { docId, kind, createdAt, authorship } = doc
      const parents = kind === 'doc' ? docBreadcrumb(docs, docId) : []
      const open = () => session.open(docId)
      return <article key={docId} className={styles.entry}>
        <div className={styles.line}>
          <time dateTime={createdAt}>{timestamp(createdAt)}</time>
          {kind === 'doc' && <span>文稿</span>}
          {authorship !== 'human' && <span>{authorship === 'ai' ? 'AI' : '人机协作'}</span>}
          {doc.tags.map(tag => <button key={tag} aria-pressed={filter.tag === tag} onClick={() => toggle(tag)}>#{tag}</button>)}
        </div>
        {kind === 'memo' ? <>
          <MemoBody key={doc.revision} memo={doc} />
          <div className={styles.line}>
            <label><input type="checkbox" checked={selected.includes(docId)} disabled={busy}
              onChange={() => select(docId)} />选中引用</label>
            <button disabled={busy} onClick={open}>编辑</button>
          </div>
        </> : <a className={styles.doc} aria-label={[...parents, pageTitle(doc)].join(' / ')}
          href={'?doc=' + docId} onClick={e => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return
          e.preventDefault()
          void open()
        }}>
          {parents.length > 0 && <small>{parents.join(' / ')}</small>}
          <strong>{pageTitle(doc)}</strong>
          {doc.excerpt && <span>{doc.excerpt}</span>}
        </a>}
      </article>
    })}
    {selected.length > 0 && <div className={styles.selection}>
      <span>已选 {selected.length} 条随记</span>
      <button disabled={busy} className={styles.primary} onClick={write}>基于所选随记写文稿</button>
      <button disabled={busy} onClick={() => setSelected([])}>取消选择</button>
    </div>}
  </div>
}

import { useState } from 'react'
import type { WritingSession } from '../data/session'
import { randomId } from '../domain/id'
import { extractInlineTags, memoDoc } from '../domain/timeline'
import styles from './Timeline.module.css'

export type MemoDraft = { text: string; manual: string[] }
type Props = {
  session: WritingSession
  busy: boolean
  draft: MemoDraft
  change: (draft: MemoDraft) => void
  published: () => void
}

export function MemoComposer({ session, busy, draft, change, published }: Props) {
  const { text, manual } = draft
  const [adding, setAdding] = useState(false)
  const tags = extractInlineTags(text, manual)
  const ready = !!text.trim() && !busy
  async function publish() {
    if (!ready) return
    const ok = await session.publish({ kind: 'memo', title: '', humanDoc: memoDoc(text, randomId), tags })
    if (!ok) return
    change({ text: '', manual: [] })
    setAdding(false)
    published()
  }
  return <section className={styles.composer} aria-label="快速发布">
    <textarea rows={3} aria-label="新随记" placeholder="记下一闪而过的想法，可用 #标签 归类…"
      value={text} readOnly={busy} onChange={e => change({ text: e.target.value, manual })}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
          e.preventDefault()
          void publish()
        }
      }} />
    <div className={styles.line}>
      {tags.map(tag => manual.includes(tag)
        ? <button key={tag} aria-label={'移除手动标签 ' + tag} disabled={busy}
            onClick={() => change({ text, manual: manual.filter(t => t !== tag) })}>#{tag} ×</button>
        : <span key={tag}>#{tag}</span>)}
      {adding
        ? <input autoFocus aria-label="随记标签" placeholder="标签名称" onBlur={() => setAdding(false)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Escape') setAdding(false)
              if (e.key !== 'Enter') return
              const tag = e.currentTarget.value.trim().replace(/^#+/, '').trim()
              if (tag && !tags.includes(tag)) change({ text, manual: [...manual, tag] })
              setAdding(false)
            }} />
        : <button disabled={busy} onClick={() => setAdding(true)}>+ 标签</button>}
      <button className={styles.primary} disabled={!ready} title="发布 (Ctrl / ⌘ + Enter)" onClick={publish}>发布</button>
    </div>
  </section>
}

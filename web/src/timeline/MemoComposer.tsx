import type { WritingSession } from '../data/session'
import { randomId } from '../domain/id'
import { extractInlineTags, memoDoc } from '../domain/timeline'
import styles from './Timeline.module.css'

type Props = {
  session: WritingSession
  busy: boolean
  text: string
  change: (text: string) => void
  published: () => void
}

export function MemoComposer({ session, busy, text, change, published }: Props) {
  const ready = !!text.trim() && !busy
  async function publish() {
    if (!ready) return
    const tags = extractInlineTags(text)
    const ok = await session.publish({ kind: 'memo', title: '', humanDoc: memoDoc(text, randomId), tags })
    if (!ok) return
    change('')
    published()
  }
  return <section className={styles.composer} aria-label="快速发布">
    <textarea rows={3} aria-label="新随记" placeholder="记下一闪而过的想法，可用 #标签 归类…"
      value={text} readOnly={busy} onChange={e => change(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
          e.preventDefault()
          void publish()
        }
      }} />
    <div className={styles.line}>
      <button className={styles.primary} disabled={!ready} title="发布 (Ctrl / ⌘ + Enter)" onClick={publish}>发布</button>
    </div>
  </section>
}

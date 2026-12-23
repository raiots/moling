import { useState } from 'react'
import type { WritingSession } from '../data/session'
import styles from './Metadata.module.css'

type Props = { session: WritingSession; state: ReturnType<WritingSession['get']>; editable: boolean }

export function DocumentMetaBar({ session, state, editable }: Props) {
  const [adding, setAdding] = useState(false)
  const { tags, citations } = state.draft
  const { createdAt, authorship } = state.source
  return <div className={styles.meta}>
    <time dateTime={createdAt}>{createdAt.slice(0, 10)}</time>
    {authorship !== 'human' && <span>{authorship === 'ai' ? 'AI 生成' : '人机协作'}</span>}
    {tags.map(tag => editable
      ? <button key={tag} className={styles.tag} aria-label={'移除标签 ' + tag}
          onClick={() => session.change({ tags: tags.filter(t => t !== tag) })}>#{tag}</button>
      : <span key={tag}>#{tag}</span>)}
    {editable && (adding
      ? <input autoFocus aria-label="新标签" placeholder="标签名称" onBlur={() => setAdding(false)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') setAdding(false)
            if (event.key !== 'Enter') return
            event.preventDefault()
            const tag = event.currentTarget.value.trim().replace(/^#+/, '').trim()
            if (tag && !tags.includes(tag)) session.change({ tags: [...tags, tag] })
            setAdding(false)
          }} />
      : <button onClick={() => setAdding(true)}>+ 标签</button>)}
    {citations.length > 0 && <span>引用了 {citations.length} 条随记</span>}
  </div>
}

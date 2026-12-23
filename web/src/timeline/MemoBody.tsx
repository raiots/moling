import { type ReactNode, useEffect, useRef, useState } from 'react'
import { readDocument } from '../data/client'
import type { Summary } from '../domain/document'
import { inlineTags, memoText } from '../domain/timeline'
import styles from './Timeline.module.css'

type Props = { memo: Summary; active: string | null; toggle: (tag: string) => void }

export function MemoBody({ memo, active, toggle }: Props) {
  const [text, setText] = useState<string>()
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return
      observer.disconnect()
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      readDocument(memo.docId, signal)
        .then(doc => setText(memoText(doc.humanDoc)))
        .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    }, { rootMargin: '480px' })
    observer.observe(ref.current!)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [memo.docId])
  const body = text ?? memo.excerpt
  const parts: ReactNode[] = []
  let start = 0
  for (const match of inlineTags(body)) {
    const tag = match[1]!
    parts.push(body.slice(start, match.index), <button key={match.index}
      aria-pressed={tag === active} onClick={() => toggle(tag)}>{match[0]}</button>)
    start = match.index + match[0].length
  }
  return <p ref={ref} className={styles.body}>{parts}{body.slice(start)}
    {failed && <small>（正文读取失败，仅显示摘要）</small>}
  </p>
}

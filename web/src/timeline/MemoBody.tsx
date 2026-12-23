import { useEffect, useRef, useState } from 'react'
import { readDocument } from '../data/client'
import type { Summary } from '../domain/document'
import { memoText } from '../domain/timeline'
import styles from './Timeline.module.css'

export function MemoBody({ memo }: { memo: Summary }) {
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
  return <p ref={ref} className={styles.body}>{text ?? memo.excerpt}
    {failed && <small>（正文读取失败，仅显示摘要）</small>}
  </p>
}

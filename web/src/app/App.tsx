import { useEffect, useState } from 'react'
import { loadDocuments, type Summary } from '../data/client'
import styles from './App.module.css'

export function App() {
  const [docs, setDocs] = useState<Summary[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadDocuments(controller.signal).then(setDocs).catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message)
    })
    return () => controller.abort()
  }, [])

  return (
    <main className={styles.sheet}>
      <header className={styles.header}>
        <h1>随笔</h1>
        <small role="status">{error ? '连接异常' : docs ? '本地演示 · 连接正常' : '连接中…'}</small>
      </header>
      {error && <p role="alert">{error}。请检查本地服务并刷新页面。</p>}
      <ul aria-label="文稿">
        {docs?.map(doc => (
          <li key={doc.docId}>
            <span>{doc.title || '未命名稿'}</span>
            <small>{doc.hasPolish ? '固定润色样例' : '人工稿'}</small>
          </li>
        ))}
      </ul>
    </main>
  )
}

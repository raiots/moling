import { useEffect, useRef, useState } from 'react'
import { searchDocuments } from '../data/search'
import type { DocId, Summary } from '../domain/document'
import { highlightParts, type SearchHit } from '../domain/search'
import { timestamp } from '../domain/timeline'
import { docBreadcrumb } from '../domain/tree'
import styles from './Search.module.css'

export type SearchViewProps = {
  docs: Summary[]
  onOpenDoc: (id: DocId) => void
  initialQuery?: string
}

const labels = { all: '全部', doc: '文稿', memo: '随记' }
type Filter = keyof typeof labels
type Result = { docs: Summary[]; hits: SearchHit[]; error?: string }

function Highlight({ text, query }: { text: string; query: string }) {
  return highlightParts(text, query).map((part, index) =>
    part.highlight ? <mark key={index}>{part.text}</mark> : part.text)
}

function SearchItem({ hit, docs, query, onOpenDoc }: SearchViewProps & { hit: SearchHit; query: string }) {
  const { docId, kind, title, snippet, tags, updatedAt, matchFields } = hit
  const name = title || (kind === 'memo' ? '' : docId === 'draft' ? '空白稿' : '未命名文稿')
  const parents = kind === 'doc' ? docBreadcrumb(docs, docId) : []
  const path = parents.length ? [...parents, name].join(' / ') : ''
  const words = query.split(/\s+/u).filter(term => !/^#./u.test(term)).join(' ')

  return <li>
    <button type="button" className={styles.hit} onClick={() => onOpenDoc(docId)}>
      <span className={styles.meta}>
        <span>{labels[kind]}</span>
        {path && <span className={styles.path} title={path}>{path}</span>}
        <time dateTime={updatedAt}>{timestamp(updatedAt)}</time>
      </span>
      {name && <strong><Highlight text={name} query={words} /></strong>}
      {snippet && <span className={styles.snippet}><Highlight text={snippet} query={words} /></span>}
      {matchFields.includes('tag') && <span className={styles.tags}>
        {tags.map(tag => <span key={tag}>#<Highlight text={tag} query={query} /></span>)}
      </span>}
    </button>
  </li>
}

export function SearchView({ docs, onOpenDoc, initialQuery = '' }: SearchViewProps) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState(initialQuery)
  const [kind, setKind] = useState<Filter>('all')
  const [response, setResult] = useState<Result | null>(null)
  const result = response?.docs === docs ? response : null

  useEffect(() => {
    if (!query.trim()) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const hits = await searchDocuments(query, signal)
        if (!signal.aborted) setResult({ docs, hits })
      } catch (err) {
        if (!signal.aborted) setResult({ docs, hits: [], error: err instanceof Error ? err.message : '搜索失败' })
      }
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, docs])

  function change(value: string) {
    setQuery(value)
    setResult(null)
  }

  function clear() {
    change('')
    input.current?.focus()
  }

  const hits = result?.hits.filter(hit => kind === 'all' || hit.kind === kind) ?? []
  let message = result?.error
  if (!query.trim()) message = '输入关键词搜索文稿和随记'
  else if (!result) message = '正在搜索…'
  else if (!hits.length && !message) message = '没有找到匹配的内容'

  return <section className={styles.search} aria-label="全库搜索" onKeyDown={event => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing || !query) return
    event.preventDefault()
    event.stopPropagation()
    clear()
  }}>
    <div className={styles.field}>
      <input ref={input} className={styles.input} type="search" autoFocus aria-label="搜索"
        placeholder="搜索文稿、随记或 #标签…" value={query} onChange={e => change(e.target.value)} />
      {query && <button type="button" aria-label="清空搜索" onClick={clear}>
        <svg viewBox="0 0 20 20" width="18" height="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <path d="M5 5l10 10M15 5 5 15" />
        </svg>
      </button>}
    </div>
    <div role="group" aria-label="类型筛选" className={styles.filters}>
      {(['all', 'doc', 'memo'] as const).map(key =>
        <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}>
          {labels[key]}
        </button>)}
    </div>
    {message && <p className={styles.message} role="status">{message}</p>}
    <ul className={styles.results}>
      {hits.map(hit => <SearchItem key={hit.docId} hit={hit} docs={docs} query={query} onOpenDoc={onOpenDoc} />)}
    </ul>
  </section>
}

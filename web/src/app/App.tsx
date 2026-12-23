import { useEffect, useState, useSyncExternalStore } from 'react'
import { loadDocuments, readDocument, type DirectoryPage } from '../data/client'
import { WritingSession } from '../data/session'
import { useReading } from '../review/useReading'
import { HoldCompare } from '../review/ModeMenu'
import { ManuscriptEditor, useManuscript } from '../editor/ManuscriptEditor'
import { Navigation } from './Navigation'
import { download } from './download'
import styles from './App.module.css'

export function App() {
  const [loaded, setLoaded] = useState<{ session: WritingSession; docs: DirectoryPage[] }>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const previous = localStorage.getItem('document')
    loadDocuments(controller.signal)
      .then(async docs => {
        const id = docs.find(doc => doc.docId === previous)?.docId ?? 'draft'
        const doc = await readDocument(id, controller.signal)
        if (!controller.signal.aborted) setLoaded({ docs, session: new WritingSession(doc) })
      }).catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message)
      })
    return () => controller.abort()
  }, [])

  if (loaded) return <WritingPage {...loaded} />
  return <main className={styles.sheet}>{error
    ? <p role="alert">{error}。<button onClick={() => location.reload()}>重新加载</button></p>
    : <p role="status">正在读取…</p>}</main>
}

function WritingPage({ session, docs }: { session: WritingSession; docs: DirectoryPage[] }) {
  const state = useSyncExternalStore(session.subscribe, session.get)
  const { draft, status, source, error } = state
  const editor = useManuscript(session, state)
  const reading = useReading(editor, session, state)

  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (session.get().status !== '已保存') event.preventDefault()
    }
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.code === 'KeyS') {
        event.preventDefault()
        if (!event.isComposing) void session.save()
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('keydown', shortcut)
    }
  }, [session])

  return <>
    <Navigation reading={reading} docs={docs} session={session} state={state} />
    {reading.focused && <HoldCompare reading={reading} />}
    {(status === '版本冲突' || error) && <div role="alert" className={styles.notice}>
      {error}
      {status === '版本冲突' && <>
        <span>其他页面已保存新版本。当前保留本地稿。</span>
        <button onClick={() => download(draft)}>导出本地稿 (.md)</button>
        <button onClick={() => session.save(true)}>以本地稿强制保存</button>
        <button onClick={() => session.open(source.docId, true)}>加载服务端最新</button>
      </>}
    </div>}
    <main className={styles.sheet}>
      <ManuscriptEditor editor={editor} reading={reading} session={session} state={state} />
    </main>
  </>
}

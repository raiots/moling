import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createDocument, loadDocuments, loadLibrary, onUnauthorized, readDocument } from '../data/client'
import { LoginForm, LoginView } from '../auth/LoginView'
import { session as checkSession } from '../data/auth'
import { connectEvents } from '../data/events'
import { WritingSession } from '../data/session'
import { useReading } from '../review/useReading'
import { ManuscriptEditor, useManuscript } from '../editor/ManuscriptEditor'
import { AiReviewView } from '../review/AiReviewView'
import { SettingsView } from '../settings/SettingsView'
import { SearchView } from '../search/SearchView'
import { TimelineView } from '../timeline/TimelineView'
import { ProposalBar } from './ProposalBar'
import { Navigation } from './Navigation'
import { download } from './download'
import styles from './App.module.css'

export function App() {
  const [access, setAccess] = useState<Awaited<ReturnType<typeof checkSession>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    checkSession(controller.signal).then(setAccess).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [])
  if (!access) return <main className={styles.sheet}>
    {failed ? <p role="alert">连接失败。<button onClick={() => location.reload()}>重新加载</button></p>
      : <p role="status">正在读取…</p>}
  </main>
  if (access.authRequired && !access.authenticated) {
    return <LoginView onLogin={() => setAccess({ ...access, authenticated: true })} />
  }
  return <Library onLogout={access.authRequired ? () => setAccess({ ...access, authenticated: false }) : undefined} />
}

type Access = { onLogout?: () => void }

function Library({ onLogout }: Access) {
  const [loaded, setLoaded] = useState<WritingSession>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const link = new URL(location.href).searchParams.get('doc')
    const previous = link ?? localStorage.getItem('document')
    loadDocuments(controller.signal)
      .then(async library => {
        const current = library.docs.find(doc => doc.docId === previous)
          ?? library.docs.find(doc => doc.docId === 'draft')
          ?? library.docs.find(doc => doc.kind === 'doc' && doc.reviewStatus !== 'pending')
        if (controller.signal.aborted) return
        const doc = current ? await readDocument(current.docId, controller.signal) : await createDocument({ kind: 'doc' })
        if (!current) library = await loadLibrary(controller.signal)
        const id = doc.docId
        if (controller.signal.aborted) return
        if (link) {
          sessionStorage.removeItem('timeline')
          history.replaceState(null, '', location.pathname)
          localStorage.setItem('document', id)
        }
        setLoaded(new WritingSession(doc, library))
      }).catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message)
      })
    return () => controller.abort()
  }, [])

  if (loaded) return <WritingPage session={loaded} onLogout={onLogout} />
  return <main className={styles.sheet}>{error
    ? <p role="alert">{error}。<button onClick={() => location.reload()}>重新加载</button></p>
    : <p role="status">正在读取…</p>}</main>
}

function WritingPage({ session, onLogout }: Access & { session: WritingSession }) {
  const state = useSyncExternalStore(session.subscribe, session.get)
  const { draft, status, source, error, view, authExpired, library: { docs } } = state
  useEffect(() => onUnauthorized(session.expire), [session])
  useEffect(() => {
    if (!authExpired) return connectEvents(session)
  }, [session, authExpired])
  const editing = view === 'doc'
  const archived = source.reviewStatus === 'archived' || !docs.some(doc => doc.docId === source.docId)
  const editor = useManuscript(session, state)
  const reading = useReading(editor, session, state)
  const page = useRef({ scroll: 0, load: state.load })
  useLayoutEffect(() => {
    if (view !== 'doc') {
      window.scrollTo(0, 0)
      return
    }
    if (page.current.load === state.load) window.scrollTo(0, page.current.scroll)
    const remember = () => { page.current = { scroll: window.scrollY, load: state.load } }
    remember()
    window.addEventListener('scroll', remember)
    return () => window.removeEventListener('scroll', remember)
  }, [view, state.load])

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

  return <Navigation reading={reading} session={session} state={state}>
    {authExpired && <div className={styles.notice}>
      <span role="alert">{status === '已保存' || status === '版本冲突'
        ? '登录已过期，请重新登录。' : '登录已过期，草稿已保留。登录后将重试保存。'}</span>
      <LoginForm onLogin={session.resume} inline />
    </div>}
    {!authExpired && (status === '版本冲突' || error || (editing && archived)) && <div role="alert" className={styles.notice}>
      {error}
      {archived && <span>文稿已在其他页面归档</span>}
      {status === '版本冲突' && <>
        <span>服务端已有新版本，当前保留本地未保存稿</span>
        <button onClick={() => download(draft)}>导出本地稿 (.md)</button>
        {!archived && <button onClick={() => session.save(true)}>以本地稿强制保存</button>}
        <button onClick={() => session.open(source.docId, true)}>加载服务端最新</button>
      </>}
    </div>}
    <main aria-label={view === 'timeline' ? '随记时间流' : undefined}>
      <TimelineView session={session} state={state} />
      {view === 'settings' && <SettingsView onLogout={onLogout} />}
      {view === 'search' && <SearchView docs={docs} onOpenDoc={id => session.open(id)} />}
      {view === 'ai' && <AiReviewView docs={docs} changes={state.library.changes}
        onReview={(id, action) => session.reviewBatch(id, action)} busy={state.busy} notice={state.notice}
        onOpen={id => session.open(id)}
        onApprove={({ docId }, parentId) => session.directory({ type: 'approve', id: docId, parentId })}
        onArchive={({ docId }) => session.directory({ type: 'archive', id: docId })} />}
      <div hidden={!editing} className={styles.sheet}>
        {source.reviewStatus === 'pending' && <ProposalBar session={session} state={state} />}
        <ManuscriptEditor editor={editor} reading={reading} session={session} state={state} />
      </div>
    </main>
  </Navigation>
}

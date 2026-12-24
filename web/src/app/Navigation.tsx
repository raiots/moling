import { ModeSwitch } from '../review/ModeSwitch'
import type { Reading } from '../review/useReading'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import { displayTitle } from '../domain/document'
import { lineage, pageTitle } from '../domain/tree'
import { views } from './views'
import { DirectoryPanel, DirectoryToggle } from './DirectoryPanel'
import { download } from './download'
import styles from './App.module.css'

type Props = { reading: Reading; session: WritingSession; state: ReturnType<WritingSession['get']> }

const wideScreen = '(min-width: 1024px)'

function Breadcrumb({ session, state }: Pick<Props, 'session' | 'state'>) {
  const { source, draft, view, library } = state
  const pending = source.reviewStatus === 'pending'
  const ancestors = lineage(library.docs, source.docId)?.slice(0, -1) ?? []
  return <nav aria-label="文稿路径" className={styles.path} data-compact={view !== 'doc' || source.kind === 'memo' || pending}>
    {view !== 'doc' ? <span aria-current="page">{views[view].label}</span> : source.kind === 'memo'
      ? <button onClick={() => session.show('timeline')}>随记</button>
      : <>
        {pending && <><button onClick={() => session.show('ai')}>{views.ai.label}</button><span aria-hidden> / </span></>}
        {ancestors.map(doc => <Fragment key={doc.docId}>
          <button title={pageTitle(doc)} onClick={() => session.open(doc.docId)}>{pageTitle(doc)}</button>
          <span aria-hidden> / </span>
        </Fragment>)}
        <span aria-current="page">{displayTitle(draft, source) || (source.docId === 'draft' ? '空白稿' : '未命名文稿')}</span>
      </>}
  </nav>
}

export function Navigation({ session, state, reading, children }: Props & { children: ReactNode }) {
  const directory = useRef<HTMLDialogElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const [desktop, setDesktop] = useState(() => matchMedia(wideScreen).matches)
  const [docked, setDocked] = useState(() => localStorage.getItem('directory') !== 'closed')
  const [drawer, setDrawer] = useState(false)
  const expanded = desktop ? docked : drawer
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8)
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  const { draft, source, status, view } = state
  const editing = view === 'doc'
  const notice = view === 'ai' ? '' : state.notice
  const { docs, changes } = state.library
  const memo = source.kind === 'memo'
  const pending = source.reviewStatus === 'pending'
  const dismiss = useCallback(() => {
    if (directory.current?.matches(':modal')) directory.current.close()
    setDrawer(false)
  }, [])
  const toggle = useCallback(() => {
    refocus.current = document.activeElement === button.current || !!directory.current?.contains(document.activeElement)
    if (desktop) {
      localStorage.setItem('directory', docked ? 'closed' : 'open')
      setDocked(!docked)
    } else if (drawer) dismiss()
    else setDrawer(true)
  }, [desktop, docked, drawer, dismiss])
  useLayoutEffect(() => {
    if (drawer) directory.current?.showModal()
    if (refocus.current && document.activeElement === document.body) button.current?.focus({ preventScroll: true })
    refocus.current = false
  }, [drawer, expanded])
  useEffect(() => {
    const size = matchMedia(wideScreen)
    function resize() {
      dismiss()
      setDesktop(size.matches)
    }
    size.addEventListener('change', resize)
    return () => size.removeEventListener('change', resize)
  }, [dismiss])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || session.get().composing) return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.code === 'Backslash') {
        event.preventDefault()
        toggle()
        return
      }
      const target = event.target
      const editing = target instanceof HTMLElement && target.isContentEditable
      const slash = event.key === '/' && !mod && !editing && !(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
      const search = mod && event.code === 'KeyK' && (event.shiftKey || !editing)
      if (event.altKey || (!search && !slash)) return
      event.preventDefault()
      dismiss()
      if (session.get().view === 'search') document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus()
      else void session.show('search')
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [session, toggle, dismiss])

  return <div className={styles.workspace} data-docked={desktop && docked}>
    <div className={styles.column} inert={desktop && !docked}>
      <DirectoryPanel panel={directory} button={button} session={session} docs={docs} active={editing ? source.docId : ''} view={view}
        pendingBatches={changes.filter(change => change.status === 'pending').length}
        busy={state.busy} notice={notice} desktop={desktop} expanded={expanded} toggle={toggle} onDismiss={dismiss} />
    </div>
    <div>
      <header className={styles.header} data-scrolled={scrolled}>
        {!expanded && <DirectoryToggle button={button} expanded={false} toggle={toggle} />}
        <Breadcrumb session={session} state={state} />
        {editing && <div role="status">{state.authExpired && status !== '已保存' ? '未保存更改' : status === '保存失败'
          ? <button onClick={() => session.save()}>保存失败，重试</button>
          : pending && status === '已保存' ? '待确认' : status}</div>}
        {editing && !memo && <ModeSwitch reading={reading} />}
        {editing && !memo && <Menu.Root modal={false}>
          <Menu.Trigger aria-label="更多操作" className={styles.more}>⋯</Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className={styles.menu + ' ' + styles.single} align="end" sideOffset={6} collisionPadding={8}>
              <Menu.Item onSelect={() => download(draft)}>导出人工 Markdown</Menu.Item>
              {(source.runs.length > 0 || source.authorship === 'ai') &&
                <Menu.Item onSelect={() => download(draft, source)}>导出融合 Markdown</Menu.Item>}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>}
        {!expanded && notice && <div role="alert" className={styles.toast}>{notice}</div>}
      </header>
      {children}
    </div>
  </div>
}

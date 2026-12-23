import { ModeMenu } from '../review/ModeMenu'
import type { Reading } from '../review/useReading'
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import { lineage, pageTitle } from '../domain/tree'
import { views } from './views'
import { DirectoryPanel } from './DirectoryPanel'
import { download } from './download'
import styles from './App.module.css'

type Props = { reading: Reading; session: WritingSession; state: ReturnType<WritingSession['get']> }

const wideScreen = '(min-width: 1024px)'

function Preference({ name, label, values }: { name: string; label: string; values: Record<string, string> }) {
  const [selected, setSelected] = useState(() => localStorage.getItem(name) ?? Object.keys(values)[0])
  function select(value: string) {
    localStorage.setItem(name, value)
    setSelected(value)
    if (name === 'focusEffect') document.documentElement.dataset.focusEffect = value
    if (name === 'theme') {
      if (value === 'system') delete document.documentElement.dataset.theme
      else document.documentElement.dataset.theme = value
    }
  }
  return <>
    <Menu.Label>{label}</Menu.Label>
    <Menu.RadioGroup value={selected} onValueChange={select} aria-label={label}>
      {Object.entries(values).map(([value, text]) => <Menu.RadioItem key={value} value={value}>
        {text}<Menu.ItemIndicator>✓</Menu.ItemIndicator>
      </Menu.RadioItem>)}
    </Menu.RadioGroup>
  </>
}

function Breadcrumb({ session, state }: Pick<Props, 'session' | 'state'>) {
  const { source, draft, view, library } = state
  const pending = source.reviewStatus === 'pending'
  const ancestors = lineage(library.docs, source.docId)?.slice(0, -1) ?? []
  return <nav aria-label="文稿路径" className={styles.path} data-compact={view !== 'doc' || source.kind === 'memo' || pending}>
    {view !== 'doc' ? <span aria-current="page">{views[view].label}</span> : source.kind === 'memo'
      ? <button onClick={() => session.show('timeline')}>随记</button>
      : <>
        {pending && <><button onClick={() => session.show('ai')}>AI</button><span aria-hidden> / </span></>}
        {ancestors.map(doc => <Fragment key={doc.docId}>
          <button title={pageTitle(doc)} onClick={() => session.open(doc.docId)}>{pageTitle(doc)}</button>
          <span aria-hidden> / </span>
        </Fragment>)}
        <span aria-current="page">{draft.title || (source.docId === 'draft' ? '空白稿' : '未命名文稿')}</span>
      </>}
  </nav>
}

export function Navigation({ session, state, reading, children }: Props & { children: ReactNode }) {
  const directory = useRef<HTMLDialogElement>(null)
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
  const { docs } = state.library
  const memo = source.kind === 'memo'
  const pending = source.reviewStatus === 'pending'
  const dismiss = useCallback(() => setDrawer(false), [])
  const toggle = useCallback(() => {
    if (desktop) {
      localStorage.setItem('directory', docked ? 'closed' : 'open')
      setDocked(!docked)
    } else if (directory.current?.open) directory.current.close()
    else {
      directory.current?.showModal()
      setDrawer(true)
    }
  }, [desktop, docked])
  useEffect(() => {
    const size = matchMedia(wideScreen)
    function resize() {
      if (directory.current?.matches(':modal')) directory.current.close()
      setDesktop(size.matches)
      setDrawer(false)
    }
    size.addEventListener('change', resize)
    return () => size.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || session.get().composing || directory.current?.querySelector('dialog:modal')) return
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
      if (directory.current?.matches(':modal')) directory.current.close()
      if (session.get().view === 'search') document.querySelector<HTMLInputElement>('main input[type="search"]')?.focus()
      else void session.show('search')
    }
    window.addEventListener('keydown', shortcut, true)
    return () => window.removeEventListener('keydown', shortcut, true)
  }, [session, toggle])

  return <div className={styles.workspace} data-docked={desktop && docked}>
    <div className={styles.column} inert={desktop && !docked}>
      <DirectoryPanel panel={directory} session={session} docs={docs} active={editing ? source.docId : ''} view={view}
        busy={state.busy} notice={notice} desktop={desktop} close={toggle} onDismiss={dismiss} />
    </div>
    <div>
      <header className={styles.header} data-scrolled={scrolled}>
        <button aria-label="文稿目录" aria-expanded={expanded} onClick={toggle} title="文稿目录 (Ctrl / ⌘ + \)">
          <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" fill="none" strokeWidth="1.6">
            <rect x="2.8" y="4" width="18.4" height="16" rx="2.2" /><path d="M9 4v16" />
          </svg>
        </button>
        <Breadcrumb session={session} state={state} />
        {editing && <div role="status">{status === '保存失败'
          ? <button onClick={() => session.save()}>保存失败，重试</button>
          : pending ? '待确认' : status}</div>}
        {editing && !memo && !pending && <ModeMenu reading={reading} />}
        <Menu.Root modal={false}>
          <Menu.Trigger aria-label="更多操作" className={styles.more}>⋯</Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className={styles.menu + ' ' + styles.preferences} align="end" sideOffset={6} collisionPadding={8}>
              {editing && !pending && <>
                <Menu.Item onSelect={() => download(draft)}>导出 Markdown</Menu.Item>
                <Menu.Separator />
              </>}
              <Preference name="theme" label="外观" values={{ system: '跟随系统', light: '浅色', dark: '深色' }} />
              <Menu.Separator />
              <Preference name="focusEffect" label="聚焦效果" values={{ blur: '虚化', dim: '淡化' }} />
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
        {!expanded && notice && <div role="alert" className={styles.toast}>{notice}</div>}
      </header>
      {children}
    </div>
  </div>
}

import { ModeMenu } from '../review/ModeMenu'
import type { Reading } from '../review/useReading'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import { directoryPages, docBreadcrumb, pageTitle } from '../domain/tree'
import { DirectoryPanel } from './DirectoryPanel'
import { download } from './download'
import styles from './App.module.css'

type Props = { reading: Reading; session: WritingSession; state: ReturnType<WritingSession['get']> }

const wideScreen = '(min-width: 1380px)'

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
    <Menu.Separator />
    <Menu.Label>{label}</Menu.Label>
    <Menu.RadioGroup value={selected} onValueChange={select} aria-label={label}>
      {Object.entries(values).map(([value, text]) => <Menu.RadioItem key={value} value={value}>
        {text}<Menu.ItemIndicator>✓</Menu.ItemIndicator>
      </Menu.RadioItem>)}
    </Menu.RadioGroup>
  </>
}

export function Navigation({ session, state, reading }: Props) {
  const directory = useRef<HTMLDialogElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8)
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  const { draft, source, status, timeline } = state
  const { docs } = state.library
  const memo = source.kind === 'memo'
  const pending = source.reviewStatus === 'pending'
  const shortcuts = useMemo(() => directoryPages(docs).filter(doc => doc.hasPolish || doc.docId === 'draft'), [docs])
  const parents = pending ? ['AI 收件箱'] : docBreadcrumb(docs, source.docId)
  function toggle() {
    const panel = directory.current!
    if (panel.open) panel.close()
    else {
      if (matchMedia(wideScreen).matches) panel.show()
      else panel.showModal()
      setExpanded(true)
    }
  }
  useEffect(() => {
    const size = matchMedia(wideScreen)
    const close = () => directory.current?.close()
    function shortcut(event: KeyboardEvent) {
      if (event.key === 'Escape' && size.matches && !event.isComposing && !event.defaultPrevented
        && !directory.current?.querySelector('[role="menu"]')) close()
      if ((event.ctrlKey || event.metaKey) && event.code === 'Backslash' && !event.isComposing) {
        event.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', shortcut, true)
    function resize() {
      if (directory.current?.matches(':modal') === size.matches) close()
    }
    size.addEventListener('change', resize)
    return () => {
      size.removeEventListener('change', resize)
      window.removeEventListener('keydown', shortcut, true)
    }
  }, [])

  return <header className={styles.header} data-scrolled={scrolled}>
    <button aria-label="文稿目录" aria-expanded={expanded} onClick={toggle} title="文稿目录 (Ctrl / ⌘ + \)">
      <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" fill="none" strokeWidth="1.6">
        <rect x="2.8" y="4" width="18.4" height="16" rx="2.2" /><path d="M9 4v16" />
      </svg>
    </button>
    <span className={styles.path} data-timeline={timeline || memo} aria-label="文稿路径">
      {timeline || memo ? '随笔 / 随记' : ['随笔', ...parents, draft.title || '未命名文稿'].join(' / ')}
    </span>
    {memo && !timeline && <button onClick={() => session.showTimeline()}>返回随记</button>}
    {!timeline && <div role="status">{status === '保存失败'
      ? <button onClick={() => session.save()}>保存失败，重试</button>
      : pending ? '待确认' : status}</div>}
    {!timeline && !memo && !pending && <ModeMenu reading={reading} />}
    <Menu.Root>
      <Menu.Trigger aria-label="更多操作" className={styles.more}>⋯</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={styles.menu} align="end" sideOffset={6} collisionPadding={8}>
          {shortcuts.map(doc => <Menu.Item key={doc.docId} onSelect={() => session.open(doc.docId)}>
            {pageTitle(doc)}{doc.hasPolish && '（润色示例）'}{!timeline && source.docId === doc.docId && <span>✓</span>}
          </Menu.Item>)}
          <Menu.Separator />
          {!timeline && !pending && <Menu.Item onSelect={() => download(draft)}>导出人工 Markdown</Menu.Item>}
          <Preference name="theme" label="外观" values={{ system: '跟随系统', light: '浅色', dark: '深色' }} />
          <Preference name="focusEffect" label="聚焦效果" values={{ blur: '虚化', dim: '淡化' }} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
    <DirectoryPanel panel={directory} session={session} docs={docs} active={timeline ? '' : source.docId} memos={timeline || memo}
      busy={state.busy} notice={state.notice} setExpanded={setExpanded} />
    {!expanded && state.notice && <div role="alert" className={styles.toast}>{state.notice}</div>}
  </header>
}

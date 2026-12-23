import { ModeMenu } from '../review/ModeMenu'
import type { Reading } from '../review/useReading'
import { useEffect, useRef, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import type { WritingSession } from '../data/session'
import type { DirectoryPage } from '../data/client'
import { download } from './download'
import styles from './App.module.css'

type Props = { reading: Reading; session: WritingSession; docs: DirectoryPage[]; state: ReturnType<WritingSession['get']> }

function label(doc: DirectoryPage) {
  const title = doc.title || (doc.docId === 'draft' ? '空白稿' : '未命名文稿')
  return doc.hasPolish ? title + '（润色示例）' : title
}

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

export function Navigation({ docs, session, state, reading }: Props) {
  const directory = useRef<HTMLDialogElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8)
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  const { draft, source, status } = state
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
      if (event.key === 'Escape' && size.matches && !event.isComposing && !event.defaultPrevented) close()
      if ((event.ctrlKey || event.metaKey) && event.code === 'Backslash' && !event.isComposing) {
        event.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', shortcut, true)
    size.addEventListener('change', close)
    return () => {
      size.removeEventListener('change', close)
      window.removeEventListener('keydown', shortcut, true)
    }
  }, [])

  return <header className={styles.header} data-scrolled={scrolled}>
    <button aria-label="文稿目录" aria-expanded={expanded} onClick={toggle} title="文稿目录 (Ctrl / ⌘ + \)">
      <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" fill="none" strokeWidth="1.6">
        <rect x="2.8" y="4" width="18.4" height="16" rx="2.2" /><path d="M9 4v16" />
      </svg>
    </button>
    <span className={styles.path}>随笔 &nbsp;/&nbsp; {draft.title || '未命名文稿'}</span>
    <div role="status">{status === '保存失败'
      ? <button onClick={() => session.save()}>保存失败，重试</button>
      : status}</div>
    <ModeMenu reading={reading} />
    <Menu.Root>
      <Menu.Trigger aria-label="更多操作" className={styles.more}>⋯</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={styles.menu} align="end" sideOffset={6} collisionPadding={8}>
          {docs.map(doc => <Menu.Item key={doc.docId} onSelect={() => session.open(doc.docId)}>
            {label(doc)}{source.docId === doc.docId && <span>✓</span>}
          </Menu.Item>)}
          <Menu.Separator />
          <Menu.Item onSelect={() => download(draft)}>导出人工 Markdown</Menu.Item>
          <Preference name="theme" label="外观" values={{ system: '跟随系统', light: '浅色', dark: '深色' }} />
          <Preference name="focusEffect" label="聚焦效果" values={{ blur: '虚化', dim: '淡化' }} />
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
    <dialog className={styles.directory} ref={directory} aria-label="文稿目录" onClose={() => setExpanded(false)}
      onClick={e => { if (e.clientX > e.currentTarget.getBoundingClientRect().right) e.currentTarget.close() }}>
      <div>随笔<button aria-label="关闭目录" onClick={toggle}>×</button></div>
      {docs.map(doc => <button key={doc.docId} data-depth={doc.depth} aria-current={source.docId === doc.docId}
        onClick={() => { toggle(); void session.open(doc.docId) }}>{label(doc)}</button>)}
    </dialog>
  </header>
}

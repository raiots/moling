import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { posToDOMRect, type Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { TextSelection, type Selection } from '@tiptap/pm/state'
import { isSafeHref } from '../domain/links'
import { convertSelection, selectedLatex } from './math/nodes'
import styles from './Editor.module.css'

function place(editor: Editor, bar: HTMLElement) {
  const { from, to } = editor.state.selection
  const box = posToDOMRect(editor.view, from, to)
  const { offsetWidth: width, offsetHeight: height } = bar
  const viewport = window.visualViewport
  const left = viewport?.offsetLeft ?? 0
  const top = viewport?.offsetTop ?? 0
  const right = left + (viewport?.width ?? innerWidth)
  const bottom = top + (viewport?.height ?? innerHeight)
  const title = editor.view.dom.closest('article')?.querySelector('textarea')?.getBoundingClientRect()
  const anchor = title && box.top - height - 10 < title.bottom ? title.top : box.top
  const above = anchor - height - 10
  const below = box.bottom + 10
  const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  const y = above >= Math.max(header, top) + 6 ? above : Math.max(header + 6, below)
  const visible = box.bottom >= top && box.top <= bottom && y + height <= bottom - 6
  bar.style.visibility = visible ? 'visible' : 'hidden'
  bar.style.top = y + 'px'
  bar.style.left = Math.max(left + 6, Math.min(right - width - 6, (box.left + box.right - width) / 2)) + 'px'
}

function LinkField({ editor, close }: { editor: Editor; close: () => void }) {
  const [value, setValue] = useState<string>(editor.getAttributes('link').href ?? '')
  const href = value.trim()
  const invalid = href && !isSafeHref(href)
  return <form onSubmit={event => {
    event.preventDefault()
    if (invalid) return
    const chain = editor.chain().extendMarkRange('link')
    if (!href) chain.unsetLink().run()
    else if (editor.state.selection.empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else chain.setLink({ href }).run()
    editor.view.focus()
    close()
  }}>
    <input aria-label="链接地址" placeholder="https://" value={value}
      aria-invalid={!!invalid} onChange={event => setValue(event.target.value)} />
    <button disabled={!!invalid}>{invalid ? '地址无效' : href ? '应用' : '移除'}</button>
  </form>
}

export function SelectionToolbar({ editor, composing }: { editor: Editor; composing: boolean }) {
  const bar = useRef<HTMLDivElement>(null)
  const [dismissed, setDismissed] = useState<Selection>()
  const [link, setLink] = useState(false)
  const { selection, active } = useEditorState({
    editor,
    selector: ({ editor }) => ({
      selection: editor.state.selection,
      active: ['bold', 'italic', 'heading', 'blockquote', 'bulletList', 'link', 'code']
        .map(name => editor.isActive(name, name === 'heading' ? { level: 2 } : {})),
    }),
    equalityFn: (a, b) => a.selection === b?.selection && a.active.every((mark, i) => mark === b.active[i]),
  })
  const selected = selection instanceof TextSelection && !selection.empty &&
    selection.$from.doc.textBetween(selection.from, selection.to).length > 0
  const open = !composing && (link || (selected && dismissed !== selection))

  useLayoutEffect(() => {
    const node = bar.current
    if (!open || !node) return
    if (link) node.querySelector('input')?.focus()
    function update() {
      if (!editor.isDestroyed && node) place(editor, node)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    for (const target of [window, window.visualViewport]) {
      target?.addEventListener('resize', update)
      target?.addEventListener('scroll', update)
    }
    return () => {
      observer.disconnect()
      for (const target of [window, window.visualViewport]) {
        target?.removeEventListener('resize', update)
        target?.removeEventListener('scroll', update)
      }
    }
  }, [editor, open, selection, link])

  useEffect(() => {
    function dismiss() {
      setDismissed(editor.state.selection)
      setLink(false)
    }
    function outside(event: Event) {
      const target = event.target as Node
      if (!bar.current?.contains(target) && !editor.view.dom.contains(target)) dismiss()
      if (link && editor.view.dom.contains(target)) setLink(false)
    }
    function shortcut(event: KeyboardEvent) {
      if (event.isComposing || composing) return
      if (event.key === 'Escape' && open) {
        event.preventDefault()
        dismiss()
        editor.view.focus()
      } else if (editor.view.hasFocus() && !event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
        event.preventDefault()
        setLink(true)
      } else if (open && event.altKey && event.key === 'F10') {
        event.preventDefault()
        bar.current?.querySelector('button')?.focus()
      }
    }
    window.addEventListener('keydown', shortcut, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('keydown', shortcut, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [composing, editor, link, open])

  if (!open) return null
  const chain = () => editor.chain().focus()
  const icon = (path: string) => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  )
  const actions = [
    { label: '粗体', icon: <b>B</b>, run: () => chain().toggleBold().run() },
    { label: '斜体', icon: <i>I</i>, run: () => chain().toggleItalic().run() },
    { label: '二级标题', icon: 'H₂', run: () => chain().toggleHeading({ level: 2 }).run() },
    { label: '引用', icon: icon('M4 5v14M9 8h11M9 12h8M9 16h11'), run: () => chain().toggleBlockquote().run() },
    { label: '无序列表', icon: icon('M4 6h.5M4 12h.5M4 18h.5M9 6h11M9 12h11M9 18h11'), run: () => chain().toggleBulletList().run() },
    { label: '链接', icon: icon('M9 15l6-6M10 7l2-2a5 5 0 017 7l-2 2M14 17l-2 2a5 5 0 01-7-7l2-2'), run: () => setLink(true) },
    { label: '行内代码', icon: icon('M8 6l-6 6 6 6M16 6l6 6-6 6'), run: () => chain().toggleCode().run() },
  ]
  if (selectedLatex(selection)) actions.push({ label: '数学公式', icon: <span>∑</span>, run: () => convertSelection(editor) })
  return <div className={styles.toolbar} ref={bar} role="toolbar" aria-label="文本格式">
    {link ? <LinkField editor={editor} close={() => setLink(false)} /> :
      actions.map(({ label, icon, run }, i) => <button key={label} title={label} aria-label={label}
        aria-pressed={active[i]} onMouseDown={event => event.preventDefault()} onClick={run}>{icon}</button>)}
  </div>
}

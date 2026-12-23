import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import type { WritingSession } from '../data/session'
import { DocumentMetaBar } from '../app/DocumentMetaBar'
import { extensions, loadEditor } from './setup'
import { unlinkedCount } from './reviewPlugin'
import { SelectionToolbar } from './SelectionToolbar'
import { canEdit } from '../domain/review'
import { AiOnlyView, ReviewSource } from '../review/AiOnlyView'
import type { Reading } from '../review/useReading'
import review from '../review/Review.module.css'
import styles from './Editor.module.css'

type Props = { session: WritingSession; state: ReturnType<WritingSession['get']> }

export function useManuscript(session: WritingSession, state: Props['state']) {
  const [options] = useState(() => ({
    extensions,
    content: state.draft.humanDoc,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': '正文', 'aria-multiline': 'true', class: styles.body! },
      scrollThreshold: { top: 80, bottom: 20, left: 0, right: 0 },
      scrollMargin: { top: 96, bottom: 48, left: 0, right: 0 },
    },
  }))
  const editor = useEditor({
    ...options,
    onUpdate: ({ editor }) => session.change({ humanDoc: editor.getJSON() }),
  })
  const loaded = useRef(state.load)
  const visible = state.view === 'doc'
  const wasVisible = useRef(visible)
  useLayoutEffect(() => {
    const returning = !wasVisible.current && visible
    wasVisible.current = visible
    if (loaded.current !== state.load) {
      loaded.current = state.load
      loadEditor(editor, session.get().draft.humanDoc)
    } else if (visible && (editor.isEmpty || returning)) {
      editor.view.focus()
    }
  }, [editor, session, state.load, visible])

  return editor
}

type EditorProps = Props & { editor: Editor; reading: Reading }

export function ManuscriptEditor({ session, state, editor, reading }: EditorProps) {
  const title = useRef<HTMLTextAreaElement>(null)
  const tab = useRef(false)
  useEffect(() => {
    function track(event: KeyboardEvent) {
      tab.current = event.type === 'keydown' && event.key === 'Tab'
    }
    window.addEventListener('keydown', track, true)
    window.addEventListener('keyup', track, true)
    return () => {
      window.removeEventListener('keydown', track, true)
      window.removeEventListener('keyup', track, true)
    }
  }, [])
  const { mode, peek, select } = reading
  const hidden = mode === 'ai-only'
  const editable = canEdit(mode) && state.source.reviewStatus !== 'pending'
  const memo = state.source.kind === 'memo'
  const { runs } = state.source
  const unlinked = useEditorState({ editor, selector: ({ editor }) => unlinkedCount(editor) })
  useLayoutEffect(() => {
    if (!title.current || state.view !== 'doc') return
    const field = title.current
    function resize() {
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(field.parentElement!)
    return () => observer.disconnect()
  }, [state.draft.title, hidden, state.view, memo])

  return <>
    <article hidden={hidden} inert={hidden} aria-hidden={hidden || undefined}
      data-mode={mode} className={review.manuscript} data-peek={peek}
      onFocusCapture={e => e.currentTarget.toggleAttribute('data-tab-focus', tab.current)}
      onPointerDownCapture={e => e.currentTarget.removeAttribute('data-tab-focus')}
      onKeyDownCapture={e => e.currentTarget.removeAttribute('data-tab-focus')}
      onCompositionStart={() => session.compose(true)} onCompositionEnd={reading.endComposition}>
      <DocumentMetaBar key={state.source.docId} session={session} state={state} editable={editable} />
      {!memo && <textarea readOnly={!editable} ref={title} rows={1} className={styles.title} placeholder="无标题随笔" aria-label="标题"
        value={state.draft.title} onChange={e => session.change({ title: e.target.value.replace(/[\r\n]+/g, ' ') })}
        onKeyDown={event => {
          if (editable && event.key === 'Enter' && !event.nativeEvent.isComposing && !state.composing) {
            event.preventDefault()
            editor.commands.focus('start')
          }
        }} />}
      <EditorContent editor={editor} onClickCapture={event => {
        if (mode !== 'focus-ai' || (event.target as Element).closest('[data-ai-widget]')) return
        select('compare', { left: event.clientX, top: event.clientY })
      }} onKeyDownCapture={event => {
        if (!editable || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
        const { empty, from } = editor.state.selection
        if (!memo && event.key === 'ArrowUp' && empty && from === 1 && !event.shiftKey &&
          !event.nativeEvent.isComposing && !state.composing) {
          event.preventDefault()
          title.current?.focus()
          title.current?.setSelectionRange(state.draft.title.length, state.draft.title.length)
        }
      }} />
    </article>
    {editable && state.view === 'doc' && <SelectionToolbar editor={editor} composing={state.composing} />}
    {hidden && <AiOnlyView draft={state.draft} runs={runs} back={() => select('human-only')} />}
    {!hidden && mode !== 'human-only' && runs.length > 0 &&
      <ReviewSource runs={runs}>
        {unlinked > 0 && <button onClick={() => select('ai-only')}>{unlinked} 条待重新关联，查看润色</button>}
      </ReviewSource>}
  </>
}

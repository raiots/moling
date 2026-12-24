import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import type { WritingSession } from '../data/session'
import { DocumentMetaBar } from '../app/DocumentMetaBar'
import { extensions, loadEditor } from './setup'
import { unlinkedOutputs } from './reviewPlugin'
import { SelectionToolbar } from './SelectionToolbar'
import { displayTitle } from '../domain/document'
import { canEdit } from '../domain/review'
import { AiOnlyView, ReviewSource, Unlinked } from '../review/AiOnlyView'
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
  const loaded = useRef({ load: state.load, id: state.source.docId })
  const visible = state.view === 'doc'
  const wasVisible = useRef(visible)
  useLayoutEffect(() => {
    const returning = !wasVisible.current && visible
    wasVisible.current = visible
    if (loaded.current.load !== state.load) {
      const navigate = visible && loaded.current.id !== state.source.docId
      loaded.current = { load: state.load, id: state.source.docId }
      loadEditor(editor, session.get().draft.humanDoc, navigate)
    } else if (visible && (editor.isEmpty || returning)) {
      editor.view.focus()
    }
  }, [editor, session, state.load, state.source.docId, visible])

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
  const { mode, select } = reading
  const hidden = mode === 'ai-only'
  const pending = state.source.reviewStatus === 'pending'
  const editable = canEdit(mode, state.source.reviewStatus)
  const memo = state.source.kind === 'memo'
  const { runs } = state.source
  const humanOnly = mode === 'human-only'
  const heading = humanOnly ? state.draft.title : displayTitle(state.draft, state.source)
  const generatedTitle = heading !== state.draft.title
  const unlinked = useEditorState({ editor, selector: ({ editor }) => unlinkedOutputs(editor) })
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
  }, [heading, hidden, state.view, memo])

  return <>
    <article hidden={hidden} inert={hidden} aria-hidden={hidden || undefined}
      data-mode={mode} className={review.manuscript}
      onFocusCapture={e => e.currentTarget.toggleAttribute('data-tab-focus', tab.current)}
      onPointerDownCapture={e => e.currentTarget.removeAttribute('data-tab-focus')}
      onKeyDownCapture={e => e.currentTarget.removeAttribute('data-tab-focus')}
      onCompositionStart={() => session.compose(true)} onCompositionEnd={reading.endComposition}>
      <DocumentMetaBar key={state.source.docId} session={session} state={state} editable={editable && !pending} />
      {!memo && <textarea readOnly={!editable || generatedTitle} ref={title} rows={1} className={styles.title} placeholder={humanOnly && state.source.authorship === 'ai' ? '输入人工标题' : '无标题随笔'} aria-label="标题"
        value={heading} onChange={e => session.change({ title: e.target.value.replace(/[\r\n]+/g, ' ') })}
        onKeyDown={event => {
          if (editable && event.key === 'Enter' && !event.nativeEvent.isComposing && !state.composing) {
            event.preventDefault()
            editor.commands.focus('start')
          }
        }} />}
      {mode === 'human-only' && !memo && state.source.authorship === 'ai' && editor.isEmpty &&
        <div className={review.hint}>这篇文稿目前仅含 AI 生成内容。你可以直接在此书写人工原稿，或切换到「对照」或「融合」查看 AI 内容。</div>}
      <EditorContent editor={editor} onKeyDownCapture={event => {
        if (!editable || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
        const { empty, from } = editor.state.selection
        if (!memo && event.key === 'ArrowUp' && empty && from === 1 && !event.shiftKey &&
          !event.nativeEvent.isComposing && !state.composing) {
          event.preventDefault()
          title.current?.focus()
          title.current?.setSelectionRange(heading.length, heading.length)
        }
      }} />
    </article>
    {editable && state.view === 'doc' && <SelectionToolbar editor={editor} composing={state.composing} />}
    {hidden && <AiOnlyView schema={editor.schema} authorship={state.source.authorship} draft={state.draft} title={heading} runs={runs} back={() => select('human-only')} />}
    {mode === 'compare' && runs.length > 0 &&
      <ReviewSource runs={runs}>
        {unlinked.length > 0 && <Unlinked outputs={unlinked} schema={editor.schema} />}
      </ReviewSource>}
  </>
}

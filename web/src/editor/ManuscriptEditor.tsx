import { useLayoutEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import type { WritingSession } from '../data/session'
import { extensions, loadEditor, sanitizePaste } from './setup'
import { SelectionToolbar } from './SelectionToolbar'
import styles from './Editor.module.css'

type Props = { session: WritingSession; state: ReturnType<WritingSession['get']> }

export function ManuscriptEditor({ session, state }: Props) {
  const title = useRef<HTMLTextAreaElement>(null)
  const [options] = useState(() => ({
    extensions,
    content: state.draft.humanDoc,
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': '正文', 'aria-multiline': 'true', class: styles.body! },
      transformPastedHTML: sanitizePaste,
      scrollThreshold: { top: 80, bottom: 20, left: 0, right: 0 },
      scrollMargin: { top: 96, bottom: 48, left: 0, right: 0 },
    },
  }))
  const editor = useEditor({
    ...options,
    onUpdate: ({ editor }) => session.change({ humanDoc: editor.getJSON() }),
  })
  const loaded = useRef(state.load)
  useLayoutEffect(() => {
    if (loaded.current !== state.load) {
      loaded.current = state.load
      loadEditor(editor, session.get().draft.humanDoc)
    } else if (editor.isEmpty) {
      editor.view.focus()
    }
  }, [editor, session, state.load])

  useLayoutEffect(() => {
    const field = title.current!
    function resize() {
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [state.draft.title])

  return <>
    <article onCompositionStart={() => session.compose(true)} onCompositionEnd={() => session.compose(false)}>
      <textarea ref={title} rows={1} className={styles.title} placeholder="无标题随笔" aria-label="标题"
        value={state.draft.title} onChange={e => session.change({ title: e.target.value.replace(/[\r\n]+/g, ' ') })}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && !state.composing) {
            event.preventDefault()
            editor.commands.focus('start')
          }
        }} />
      <EditorContent editor={editor} onKeyDownCapture={event => {
        const { empty, from } = editor.state.selection
        if (event.key === 'ArrowUp' && empty && from === 1 && !event.shiftKey &&
          !event.nativeEvent.isComposing && !state.composing) {
          event.preventDefault()
          title.current?.focus()
          title.current?.setSelectionRange(state.draft.title.length, state.draft.title.length)
        }
      }} />
    </article>
    <SelectionToolbar editor={editor} composing={state.composing} />
  </>
}

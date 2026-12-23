import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { readDocument } from '../data/client'
import type { WritingSession } from '../data/session'
import type { Snapshot } from '../domain/document'
import { randomId } from '../domain/id'
import { canInlineEditMemo, editMemo, memoDoc, memoText, timestamp } from '../domain/timeline'
import styles from './Timeline.module.css'

type Edit = { source: Snapshot; humanDoc: Snapshot['humanDoc'] }

function focusComposer(field: HTMLTextAreaElement | null) {
  field?.focus({ preventScroll: true })
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

export function useMemoComposer(session: WritingSession, visible: boolean) {
  const [draft, setDraft] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [visible])
  const source = edit?.source
  const text = edit ? memoText(edit.humanDoc) : draft

  async function start(id: string) {
    if (session.get().busy) return
    if (edit && (source?.docId === id || text !== memoText(edit.source.humanDoc))) {
      if (source?.docId !== id && !error) setError('请先保存或取消当前随记的修改')
      focusComposer(input.current)
      return
    }
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      const memo = await readDocument(id, signal)
      if (controller.signal.aborted || session.get().view !== 'timeline') return
      if (!canInlineEditMemo(memo.humanDoc)) {
        setEdit(undefined)
        await session.open(memo)
        return
      }
      setEdit({ source: memo, humanDoc: memo.humanDoc })
    } catch {
      if (!controller.signal.aborted) {
        setError('随记读取失败，请重试')
        focusComposer(input.current)
      }
    } finally {
      if (request.current === controller) setLoading(false)
    }
  }

  function cancel() {
    request.current?.abort()
    setEdit(undefined)
    setError('')
    input.current?.focus()
  }

  async function save() {
    try {
      const humanDoc = edit?.humanDoc ?? memoDoc(text, randomId)
      await session.saveMemo(source, humanDoc)
      if (!source) setDraft('')
      cancel()
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败，请重试')
      return false
    }
  }

  function change({ value, selectionStart }: HTMLTextAreaElement) {
    if (edit) setEdit({ ...edit, humanDoc: editMemo(edit.humanDoc, value, selectionStart, randomId) })
    else setDraft(value)
  }

  return { input, text, source, loading, error, start, save, cancel, change }
}

type Props = {
  composer: ReturnType<typeof useMemoComposer>
  busy: boolean
  published: () => void
}

export function MemoComposer({ composer, busy, published }: Props) {
  const { source, text, error, input, loading, save, change, cancel } = composer
  const ready = !!text.trim() && !busy && !loading
  const action = source ? '保存修改' : '发布'
  useLayoutEffect(() => {
    if (source) focusComposer(input.current)
  }, [input, source])

  async function submit() {
    if (!ready) return
    if (await save() && !source) published()
  }

  return <section className={styles.composer} aria-label="快速发布" aria-busy={busy || loading}
    onKeyDown={e => {
      if (busy || e.nativeEvent.isComposing) return
      if (e.key === 'Escape' && (source || loading)) {
        e.preventDefault()
        cancel()
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!e.repeat) void submit()
      }
    }}>
    <textarea ref={input} rows={3} aria-label={source ? '编辑随记' : '新随记'}
      placeholder="记下一闪而过的想法，可用 #标签 归类…"
      value={text} readOnly={busy || loading} onChange={e => change(e.currentTarget)} />
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.line}>
      {source && <span>正在编辑 <time dateTime={source.createdAt}>{timestamp(source.createdAt)}</time></span>}
      <div className={styles.actions}>
        {source && <button disabled={busy} onClick={cancel} title="取消 (Esc)">取消</button>}
        <button className={styles.primary} disabled={!ready} title={action + ' (Ctrl / ⌘ + Enter)'} onClick={submit}>
          {action}
        </button>
      </div>
    </div>
  </section>
}

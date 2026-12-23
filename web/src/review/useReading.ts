import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import type { WritingSession } from '../data/session'
import { canEdit, readingMode, type Mode } from '../domain/review'
import { rememberPosition } from '../editor/readingAnchor'
import { updateReview } from '../editor/reviewPlugin'
import { usePeek } from './usePeek'

export type Reading = ReturnType<typeof useReading>
type Point = { left: number; top: number }

export function useReading(editor: Editor, session: WritingSession, state: ReturnType<WritingSession['get']>) {
  const { source, load, composing } = state
  const storageKey = 'readingMode:' + source.docId
  const [choice, setChoice] = useState<{ storageKey: string; mode: Mode }>()
  const saved = useMemo(() => localStorage.getItem(storageKey), [storageKey])
  const mode = choice?.storageKey === storageKey ? choice.mode : readingMode(saved, source.runs)
  const focused = mode === 'focus-human' || mode === 'focus-ai'
  const { peek, setPeek } = usePeek(focused && !composing)
  const restore = useRef<(() => void) | null>(null)
  const manuscript = useRef<{ load: number; top: number; position: () => void } | null>(null)
  const pending = useRef<Mode | null>(null)

  function select(next: Mode, point?: Point) {
    if (session.get().composing) {
      pending.current = next
      return
    }
    if (next === mode) return
    const prior = manuscript.current
    const position = mode === 'ai-only' && prior?.load === load && prior.top === scrollY
      ? prior.position : rememberPosition(editor)
    restore.current = () => {
      position()
      manuscript.current = next === 'ai-only' ? { load, top: scrollY, position } : null
      if (!canEdit(next)) return
      if (point) {
        const hit = editor.view.posAtCoords(point)
        if (hit) editor.commands.setTextSelection(hit.pos)
      }
      editor.view.focus()
    }
    setPeek(false)
    localStorage.setItem(storageKey, next)
    setChoice({ storageKey, mode: next })
  }

  function endComposition() {
    session.compose(false)
    if (pending.current) select(pending.current)
    pending.current = null
  }

  useLayoutEffect(() => {
    updateReview(editor, { mode, runs: source.runs, peek })
    restore.current?.()
    restore.current = null
  }, [editor, load, mode, source.runs, peek])

  return { mode, select, focused, peek, setPeek, endComposition }
}

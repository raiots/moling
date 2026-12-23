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
  const preferred = choice?.storageKey === storageKey ? choice.mode : readingMode(saved, source.runs)
  const mode = source.reviewStatus === 'pending' ? 'human-only' : preferred
  const focused = mode === 'focus-human' || mode === 'focus-ai'
  const { peek, setPeek } = usePeek(state.view === 'doc' && focused && !composing)
  const restore = useRef<(() => ReturnType<typeof rememberPosition>) | null>(null)
  const previous = useRef({ mode, load })
  const manuscript = useRef<{ load: number; top: number; position: ReturnType<typeof rememberPosition> } | null>(null)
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
      if (!canEdit(next)) return position
      if (point) {
        const hit = editor.view.posAtCoords(point)
        if (hit) editor.commands.setTextSelection(hit.pos)
      }
      editor.view.focus()
      return position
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
    const from = previous.current.load === load ? previous.current.mode : mode
    previous.current = { mode, load }
    const article = editor.view.dom.closest('article')!
    const opening = from === 'human-only' && !mode.endsWith('-only')
    const closing = mode === 'human-only' && !!article.querySelector('[data-ai-widget]') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    article.toggleAttribute('data-returning', from === 'ai-only' && mode !== from)
    article.toggleAttribute('data-opening', opening)
    const settings = { mode, runs: source.runs, peek, readOnly: source.reviewStatus === 'pending' }
    updateReview(editor, { ...settings, closing })
    if (opening) {
      void article.offsetHeight
      article.removeAttribute('data-opening')
    }
    const position = restore.current?.()
    restore.current = null
    if (!position && !closing) return
    const transitions = article.getAnimations({ subtree: true }).filter(animation =>
      animation instanceof CSSTransition && ['margin-bottom', 'grid-template-rows'].includes(animation.transitionProperty))
    if (!transitions.length && !closing) return
    const controller = new AbortController()
    let tracking = !!position && scrollY > 0
    let frame = 0
    function track() {
      if (!tracking || controller.signal.aborted) return
      position?.(false)
      frame = requestAnimationFrame(track)
    }
    for (const event of ['wheel', 'touchmove']) {
      window.addEventListener(event, () => { tracking = false }, { signal: controller.signal })
    }
    article.addEventListener('pointerdown', () => { tracking = false }, { signal: controller.signal })
    article.addEventListener('keydown', () => { tracking = false }, { signal: controller.signal })
    track()
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (controller.signal.aborted) return
      if (closing && !editor.isDestroyed) updateReview(editor, settings)
      if (tracking) position?.(false)
      controller.abort()
    })
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [editor, load, mode, source.runs, source.reviewStatus, peek])

  return { mode, select, focused, peek, setPeek, endComposition }
}

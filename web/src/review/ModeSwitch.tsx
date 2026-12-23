import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { modes, type Mode } from '../domain/review'
import type { Reading } from './useReading'
import styles from './Review.module.css'

const labels: Record<Mode, string> = { 'human-only': '只看我', compare: '对照', 'ai-only': '只看 AI' }
const icons = {
  'human-only': <>
    <circle cx="12" cy="7.5" r="3.75" />
    <path d="M4.5 20c0-3.5 3-5.8 7.5-5.8s7.5 2.3 7.5 5.8" />
  </>,
  compare: <>
    <rect x="8" y="7" width="12" height="14" rx="2" />
    <path d="M15.5 4V3H6a2 2 0 0 0-2 2v11h1M11.5 12h5m-5 4h3.5" />
  </>,
  'ai-only': <path d="M10 4.5C11.2 11 12 12 18.5 13 12 14 11.2 15 10 21.5 9 15 8 14 1.5 13 8 12 9 11 10 4.5ZM18.5 2v6m-3-3h6" />,
}

type Drag = { id: number; start: number; center: number; step: number }

function position({ center, step }: Drag, x: number) {
  return Math.max(0, Math.min(modes.length - 1, (x - center) / step))
}

export function ModeSwitch({ reading: { mode, select } }: { reading: Reading }) {
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const selected = modes.indexOf(mode)

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return
    event.preventDefault()
    const track = event.currentTarget
    const first = track.querySelector('button')!.getBoundingClientRect()
    track.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, start: event.clientX, center: first.x + first.width / 2, step: first.width }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (current?.id !== event.pointerId) return
    if (preview === null && Math.abs(event.clientX - current.start) < 3) return
    setPreview(position(current, event.clientX))
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (current?.id !== event.pointerId) return
    drag.current = null
    setPreview(null)
    if (event.type === 'pointerup') select(modes[Math.round(position(current, event.clientX))]!)
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + modes.length - 1) % modes.length; break
      case 'ArrowRight': next = (index + 1) % modes.length; break
      case 'Home': next = 0; break
      case 'End': next = modes.length - 1; break
      default: return
    }
    event.preventDefault()
    event.currentTarget.parentElement!.querySelectorAll('button')[next]!.focus({ preventScroll: true })
    select(modes[next]!, 'switch')
  }

  return <div className={styles.track} role="radiogroup" aria-label="阅读模式" aria-orientation="horizontal"
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
    <span className={styles.slider} aria-hidden="true" data-dragging={preview !== null}
      style={{ transform: 'translateX(' + (preview ?? selected) * 100 + '%)' }} />
    {modes.map((value, index) => <button key={value} type="button" role="radio" aria-checked={mode === value}
      aria-label={labels[value]} title={labels[value]} tabIndex={mode === value ? 0 : -1}
      onKeyDown={event => navigate(event, index)}
      onClick={event => { if (event.detail === 0) select(value, 'switch') }}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none"
        stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {icons[value]}
      </svg>
    </button>)}
  </div>
}

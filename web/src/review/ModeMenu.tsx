import { useRef } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { canEdit, modes, type Mode } from '../domain/review'
import type { Reading } from './useReading'
import layout from '../app/App.module.css'
import styles from './Review.module.css'

const labels: Record<Mode, [string, string]> = {
  'human-only': ['只看我', '只显示可编辑的原稿'],
  'focus-human': ['聚焦我', '突出原稿，弱化润色'],
  compare: ['对照', '逐段对照原稿和润色'],
  'focus-ai': ['聚焦 AI', '突出润色，点击原稿可编辑'],
  'ai-only': ['只看 AI', '按批次顺序阅读润色'],
}

export function HoldCompare({ reading }: { reading: Reading }) {
  const { peek, setPeek } = reading
  const release = () => setPeek(false)
  return <button className={styles.hold} aria-pressed={peek}
    onPointerDown={event => {
      event.preventDefault()
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      setPeek(true)
    }} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
    onKeyDown={e => {
      if (e.key !== ' ' && e.key !== 'Enter') return
      e.preventDefault()
      setPeek(true)
    }}
    onKeyUp={release} onBlur={release}>按住对照</button>
}

export function ModeMenu({ reading }: { reading: Reading }) {
  const { mode, select } = reading
  const editing = useRef(false)
  return <Menu.Root modal={false}>
    <Menu.Trigger aria-label={'阅读模式，' + labels[mode][0]}>{labels[mode][0]}</Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className={layout.menu} align="end" sideOffset={6} collisionPadding={8}
        onCloseAutoFocus={event => {
          if (editing.current) event.preventDefault()
          editing.current = false
        }}>
        <Menu.RadioGroup aria-label="阅读模式" value={mode}>
          {modes.map(value => <Menu.RadioItem key={value} value={value} onSelect={() => {
            editing.current = mode !== value && canEdit(value)
            select(value)
          }}>
            <span><span>{labels[value][0]}</span><small className={styles.description}>{labels[value][1]}</small></span>
            <Menu.ItemIndicator>✓</Menu.ItemIndicator>
          </Menu.RadioItem>)}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>
}

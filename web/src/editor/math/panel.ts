import { renderMath, withinLimit } from './render'
import styles from './Math.module.css'

type Submit = (value: string | null, focus: boolean) => void

export function mathPanel(block: boolean, latex: string, submit: Submit) {
  const box = document.createElement(block ? 'div' : 'span')
  box.className = block ? styles.panel! : styles.popover!
  box.setAttribute('role', 'group')
  box.setAttribute('aria-label', '编辑公式')
  const preview = document.createElement('span')
  preview.className = styles.preview!
  const input = document.createElement(block ? 'textarea' : 'input')
  input.setAttribute('aria-label', 'LaTeX 源码')
  input.spellcheck = false
  input.autocomplete = 'off'
  input.placeholder = '输入 LaTeX 公式'
  input.value = latex
  const help = document.createElement('span')
  help.className = styles.help!
  help.textContent = block ? '⌘ / Ctrl + Enter 完成' : 'Enter 完成'
  const done = document.createElement('button')
  done.type = 'button'
  done.textContent = '完成'
  box.append(preview, input, help, done)
  const controller = new AbortController()
  const { signal } = controller
  function refresh() {
    const valid = withinLimit(input.value)
    const present = /\P{White_Space}/u.test(input.value)
    done.disabled = !valid
    if (!valid) preview.textContent = '公式过长，请缩短至 16 KiB 以内'
    else if (present) renderMath(preview, input.value, block)
    else preview.textContent = '公式预览'
    done.textContent = present ? '完成' : '删除'
  }
  function finish(focus: boolean) {
    if (signal.aborted) return
    if (done.disabled) {
      input.focus()
      return
    }
    submit(/\P{White_Space}/u.test(input.value) ? input.value : '', focus)
  }
  refresh()
  done.onclick = () => finish(true)
  input.oninput = refresh
  box.onkeydown = event => {
    if (event.isComposing) return
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
      finish(true)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      submit(null, true)
    } else if (event.target === input && ((event.key === 'Enter' && (!block || event.metaKey || event.ctrlKey)) ||
      (event.key === 'Backspace' && !input.value))) {
      event.preventDefault()
      finish(true)
    }
  }

  function mount(anchor: HTMLElement) {
    if (!block) {
      function place() {
        const rect = anchor.getBoundingClientRect()
        const max = innerWidth - box.offsetWidth - 12
        box.style.left = Math.max(12, Math.min(rect.left, max)) + 'px'
        const top = rect.bottom + box.offsetHeight + 16 < innerHeight ? rect.bottom + 8 : rect.top - box.offsetHeight - 8
        box.style.top = Math.max(64, top) + 'px'
      }
      place()
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(place)
        observer.observe(box)
        signal.addEventListener('abort', () => observer.disconnect())
      }
      window.addEventListener('scroll', place, { signal })
      window.addEventListener('resize', place, { signal })
    }
    document.addEventListener('pointerdown', event => {
      if (box.contains(event.target as Node)) return
      if (done.disabled) event.preventDefault()
      finish(false)
    }, { capture: true, signal })
    box.addEventListener('focusout', event => {
      if (event instanceof FocusEvent && event.relatedTarget && !box.contains(event.relatedTarget as Node)) finish(false)
    }, { signal })
    input.focus()
    input.select()
  }
  return { box, mount, destroy: () => controller.abort() }
}

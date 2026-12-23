import katex from 'katex'
import 'katex/dist/katex.min.css'
import styles from './Math.module.css'

export function withinLimit(latex: string) {
  return new TextEncoder().encode(latex).length <= 16384
}

export function renderMath(element: HTMLElement, latex: string, displayMode: boolean) {
  element.classList.remove(styles.error!)
  try {
    katex.render(latex, element, {
      displayMode, trust: false, throwOnError: false, maxSize: 20, maxExpand: 500,
    })
    if (!element.querySelector('.katex-error')) return
  } catch {
    // 未完成的嵌套表达式也应允许继续编辑。
  }
  element.textContent = latex
  element.classList.add(styles.error!)
}

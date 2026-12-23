import { humanFields, type Manuscript } from '../domain/document'

export function download(draft: Manuscript) {
  const blob = new Blob([humanFields(draft).humanMarkdown], { type: 'text/markdown;charset=utf-8' })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = (draft.title.trim().slice(0, 100).replace(/[\\/:*?"<>|]/g, '-') || '未命名文稿') + '.md'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}

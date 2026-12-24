import { mergedMarkdown } from '../domain/review'
import { displayTitle, humanFields, type Manuscript, type Snapshot } from '../domain/document'

export function download(draft: Manuscript, merged?: Snapshot) {
  const title = merged ? displayTitle(draft, merged) : draft.title
  const markdown = merged ? mergedMarkdown(title, draft.humanDoc, merged.runs, merged.authorship)
    : humanFields(draft).humanMarkdown
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(blob)
  anchor.download = (title.trim().slice(0, 100).replace(/[\\/:*?"<>|]/g, '-') || '未命名文稿') + (merged ? '-融合.md' : '.md')
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}

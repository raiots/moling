import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import type { Schema } from '@tiptap/pm/model'
import type { Authorship, Manuscript, Run } from '../domain/document'
import { projectMerged, type PolishOutput } from '../domain/review'
import { renderPolish } from './polishBlock'
import { renderBlock } from './renderBlock'
import editor from '../editor/Editor.module.css'
import styles from './Review.module.css'

type Props = { draft: Manuscript; title: string; runs: Run[]; authorship: Authorship; schema: Schema; back: () => void }

export function ReviewSource({ runs, children }: { runs: Run[]; children?: ReactNode }) {
  return <footer className={styles.source}>
    {[...new Set(runs.map(run => run.label))].join(' · ')}
    {children}
  </footer>
}

export function Unlinked({ outputs, schema }: { outputs: PolishOutput[]; schema: Schema }) {
  return <details>
    <summary>{outputs.length} 条待重新关联，查看润色</summary>
    {outputs.map(output => <div key={JSON.stringify(output)}
      ref={element => { if (element && !element.firstChild) renderPolish(element, output, schema) }} />)}
  </details>
}

export function AiOnlyView({ draft, title, runs, authorship, schema, back }: Props) {
  const blocks = useMemo(() => projectMerged(draft.humanDoc, runs, authorship), [draft.humanDoc, runs, authorship])
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!content.current) return
    const fragment = document.createDocumentFragment()
    for (const [index, block] of blocks.entries()) {
      const element = renderBlock(schema, block.node)
      element.dataset.origin = block.origin
      element.dataset.mergedBlock = ''
      element.dataset.blockIndex = String(block.origin === 'human' ? block.blockIndex : index)
      if (block.origin === 'ai') {
        const { runId, groupId, id, sourceId } = block.output
        Object.assign(element.dataset, { runId, groupId, outputId: id })
        if (sourceId) element.dataset.sourceId = sourceId
      } else if (block.node.attrs?.id) element.dataset.sourceId = block.node.attrs.id
      fragment.append(element)
    }
    content.current.replaceChildren(fragment)
  }, [blocks, schema])
  return <section aria-label="融合" className={styles.outputs}>
    {(blocks.length > 0 || title.trim()) && <h1>{title.trim() || '无标题随笔'}</h1>}
    {blocks.length ? <>
      <div ref={content} className={editor.body} />
      {runs.length > 0 && <ReviewSource runs={runs} />}
    </> : <div className={styles.empty}>暂无正文。<button onClick={back}>返回原稿</button></div>}
  </section>
}

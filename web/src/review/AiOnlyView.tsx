import { useMemo, type ReactNode } from 'react'
import type { Manuscript, Run } from '../domain/document'
import { projectAiOnly } from '../domain/review'
import { polishBlock } from './polishBlock'
import styles from './Review.module.css'

type Props = { draft: Manuscript; runs: Run[]; back: () => void }

export function ReviewSource({ runs, children }: { runs: Run[]; children?: ReactNode }) {
  return <footer className={styles.source}>
    {[...new Set(runs.map(run => run.label))].join(' · ')}
    {children}
  </footer>
}

export function AiOnlyView({ draft, runs, back }: Props) {
  const outputs = useMemo(() => projectAiOnly(draft.humanDoc, runs), [draft.humanDoc, runs])
  return <section aria-label="只看 AI" className={styles.outputs}>
    {outputs.length ? <>
      <h1>{draft.title.trim() || '无标题随笔'}</h1>
      {outputs.map(output => <div key={JSON.stringify(output)}
        ref={element => { if (element && !element.firstChild) element.append(polishBlock(output)) }} />)}
      <ReviewSource runs={runs} />
    </> : <div className={styles.empty}>这篇文稿还没有润色结果。<button onClick={back}>返回原稿</button></div>}
  </section>
}

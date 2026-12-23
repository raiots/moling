import { editableDoc, type Manuscript, type Snapshot } from '../domain/document'
import type { Library } from './directory'
import { randomId } from '../domain/id'

type SaveStatus = '已保存' | '未保存更改' | '正在保存' | '保存失败' | '版本冲突'
export type Draft = Manuscript & Pick<Snapshot, 'tags' | 'citations'>
export type View = 'doc' | 'timeline' | 'search' | 'ai' | 'settings'
export type State = {
  library: Library
  view: View
  authExpired: boolean
  busy: boolean
  notice: string
  source: Snapshot
  status: SaveStatus
  draft: Draft
  composing: boolean
  error: string
  load: number
}

export function initial(source: Snapshot, load: number): Omit<State, 'library' | 'authExpired' | 'busy' | 'notice' | 'view'> {
  const humanDoc = editableDoc(source.humanDoc, randomId())
  const { title, tags, citations } = source
  return { source, draft: { title, tags, citations, humanDoc }, status: '已保存', composing: false, error: '', load }
}

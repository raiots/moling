import { editableDoc, type DocId, type Manuscript, type Snapshot } from '../domain/document'
import { randomId } from '../domain/id'
import { readDocument, writeDocument } from './client'

export type SaveStatus = '已保存' | '未保存更改' | '正在保存' | '保存失败' | '版本冲突'
type State = {
  source: Snapshot
  status: SaveStatus
  draft: Manuscript
  composing: boolean
  error: string
  load: number
}

function initial(source: Snapshot, load: number): State {
  const humanDoc = editableDoc(source.humanDoc, randomId())
  return { source, draft: { title: source.title, humanDoc }, status: '已保存', composing: false, error: '', load }
}

export class WritingSession {
  private state: State
  private listeners = new Set<() => void>()
  private timer?: number
  private saving?: Promise<void>
  private conflict?: string
  private request = 0

  constructor(source: Snapshot) {
    this.state = initial(source, 0)
  }

  get = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private update(changes: Partial<State>) {
    this.state = { ...this.state, ...changes }
    this.listeners.forEach(notify => notify())
  }

  change(fields: Partial<Manuscript>) {
    const draft = { ...this.state.draft, ...fields }
    this.update({ draft, status: this.conflict ? '版本冲突' : '未保存更改' })
    this.schedule()
  }

  compose(composing: boolean) {
    this.update({ composing })
    this.schedule()
  }

  private schedule() {
    window.clearTimeout(this.timer)
    if (!this.state.composing && this.state.status === '未保存更改' && !this.saving) {
      this.timer = window.setTimeout(() => this.save(), 800)
    }
  }

  async save(force = false) {
    if (this.saving) await this.saving
    if (this.saving || this.state.composing || this.state.status === '已保存' || (this.conflict && !force)) return
    window.clearTimeout(this.timer)
    this.saving = this.persist()
    await this.saving
    this.saving = undefined
    this.schedule()
  }

  private async persist() {
    const { source, draft } = this.state
    this.update({ status: '正在保存', error: '' })
    try {
      const result = await writeDocument(draft, source.docId, this.conflict ?? `"${source.revision}"`)
      if (result.conflict !== undefined) {
        this.conflict = result.conflict
        this.update({ status: '版本冲突' })
        return
      }
      this.conflict = undefined
      this.update({ source: result.saved, status: this.state.draft === draft ? '已保存' : '未保存更改' })
    } catch {
      this.update({ status: this.conflict ? '版本冲突' : '保存失败', error: this.conflict ? '保存失败，请重试' : '' })
    }
  }

  async open(id: DocId, discard = false) {
    if (this.state.composing || (id === this.state.source.docId && !discard)) return
    const request = ++this.request
    if (!discard) await this.save()
    if (this.saving || this.state.composing || (!discard && this.state.status !== '已保存')) return
    const previous = this.state.draft
    try {
      const next = await readDocument(id)
      if (request !== this.request || this.state.composing || this.saving || this.state.draft !== previous) return
      if (discard && !this.conflict) return
      this.conflict = undefined
      this.update(initial(next, this.state.load + 1))
      localStorage.setItem('document', id)
    } catch {
      if (request === this.request) this.update({ error: '读取失败，请重新打开文稿' })
    }
  }
}

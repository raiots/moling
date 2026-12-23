import { editableDoc, type DocId, type Manuscript, type Snapshot } from '../domain/document'
import { mutate, refresh, type DirectoryAction, type Library } from './directory'
import { randomId } from '../domain/id'
import { readDocument, writeDocument } from './client'

export type SaveStatus = '已保存' | '未保存更改' | '正在保存' | '保存失败' | '版本冲突'
type Draft = Manuscript & Pick<Snapshot, 'tags' | 'citations'>
type State = {
  library: Library
  busy: boolean
  notice: string
  source: Snapshot
  status: SaveStatus
  draft: Draft
  composing: boolean
  error: string
  load: number
}

function initial(source: Snapshot, load: number): Omit<State, 'library' | 'busy' | 'notice'> {
  const humanDoc = editableDoc(source.humanDoc, randomId())
  const { title, tags, citations } = source
  return { source, draft: { title, tags, citations, humanDoc }, status: '已保存', composing: false, error: '', load }
}

export class WritingSession {
  private state: State
  private listeners = new Set<() => void>()
  private timer?: number
  private saving?: Promise<void>
  private conflict?: string
  private request = 0
  private previous = 'draft'
  private noticeTimer?: number

  constructor(source: Snapshot, library: Library) {
    this.state = { ...initial(source, 0), library, busy: false, notice: '' }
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

  change(fields: Partial<Draft>) {
    if (this.state.source.reviewStatus === 'pending') return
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
    if (!this.state.busy && !this.state.composing && this.state.status === '未保存更改' && !this.saving) {
      this.timer = window.setTimeout(() => this.save(), 800)
    }
  }

  async save(force = false) {
    if (this.saving) await this.saving
    if (this.state.busy || this.saving || this.state.composing || this.state.status === '已保存' || (this.conflict && !force)) return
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
      this.update({ source: result.saved })
      await this.refreshLibrary()
      this.update({ status: this.state.draft === draft ? '已保存' : '未保存更改' })
    } catch {
      this.update({ status: this.conflict ? '版本冲突' : '保存失败', error: this.conflict ? '保存失败，请重试' : '' })
    }
  }

  private notify(notice: string) {
    window.clearTimeout(this.noticeTimer)
    this.update({ notice })
    this.noticeTimer = window.setTimeout(() => this.update({ notice: '' }), 5000)
  }

  private async refreshLibrary() {
    try {
      this.update({ library: await refresh() })
    } catch {
      this.notify('目录读取失败，请刷新后重试')
    }
  }

  async directory(action: DirectoryAction) {
    if (this.state.busy || this.state.composing) return
    if (action.type === 'create') {
      await this.save()
      if (this.state.status !== '已保存') return
    }
    if (this.saving) await this.saving
    if (this.state.busy) return
    this.request++
    this.update({ busy: true, notice: '' })
    let open: DocId | undefined
    try {
      const { library, source, notice, open: next } = await mutate(action, this.state.library, this.state.source, this.previous)
      if (source && this.state.source.reviewStatus === 'pending' && notice) {
        this.update(initial(source, this.state.load + 1))
      } else if (source) this.update({ source })
      this.update({ library })
      if (notice) this.notify(notice)
      open = next
    } catch (error) {
      this.notify(error instanceof Error ? error.message : '目录操作失败，请重试')
    } finally {
      this.update({ busy: false })
      this.schedule()
    }
    if (open) await this.open(open)
  }

  async open(id: DocId, discard = false) {
    if (this.state.busy || this.state.composing || (id === this.state.source.docId && !discard)) return
    const request = ++this.request
    if (!discard) await this.save()
    if (this.saving || this.state.composing || (!discard && this.state.status !== '已保存')) return
    const previous = this.state.draft
    try {
      const next = await readDocument(id)
      const listed = this.state.library.docs.find(doc => doc.docId === id)
      if (listed?.revision !== next.revision) await this.refreshLibrary()
      if (request !== this.request || this.state.composing || this.saving || this.state.draft !== previous) return
      if (discard && !this.conflict) return
      if (next.reviewStatus === 'archived') {
        this.notify('提案已在其他页面归档')
        return
      }
      this.conflict = undefined
      if (this.state.source.reviewStatus !== 'pending') this.previous = this.state.source.docId
      this.update(initial(next, this.state.load + 1))
      localStorage.setItem('document', id)
    } catch {
      if (request === this.request) this.update({ error: '读取失败，请重新打开文稿' })
    }
  }
}

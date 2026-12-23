import type { DocId, Manuscript, Snapshot } from '../domain/document'
import { extractInlineTags, memoText } from '../domain/timeline'
import { mutate, refresh, type DirectoryAction, type Library } from './directory'
import { initial, type Draft, type State, type View } from './writingState'
import { createDocument, readDocument, writeDocument } from './client'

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
    const view = sessionStorage.getItem('timeline') === '1' ? 'timeline' : 'doc'
    this.state = { ...initial(source, 0), library, busy: false, notice: '', view }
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
    if (fields.humanDoc && this.state.source.kind === 'memo') {
      const oldTags = new Set(extractInlineTags(memoText(this.state.draft.humanDoc)))
      draft.tags = extractInlineTags(memoText(fields.humanDoc), draft.tags.filter(tag => !oldTags.has(tag)))
    }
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
    if (action.type === 'create' || action.type === 'archive') {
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
    if (open) await this.open(open, false, action.type === 'create' ? 'doc' : this.state.view)
  }

  async show(view: Exclude<View, 'doc'>) {
    if (this.state.busy || this.state.composing) return
    const request = ++this.request
    if (this.state.view === view) return
    await this.save()
    if (request !== this.request || this.state.status !== '已保存' || this.state.composing) return
    if (view === 'timeline') sessionStorage.setItem('timeline', '1')
    else sessionStorage.removeItem('timeline')
    this.update({ view })
  }

  async saveMemo(source: Snapshot | undefined, humanDoc: Manuscript['humanDoc']) {
    if (this.state.busy || this.state.view !== 'timeline') throw new Error('请稍后重试')
    this.request++
    this.update({ busy: true, notice: '' })
    try {
      const text = memoText(humanDoc)
      if (source) {
        const previous = new Set(extractInlineTags(memoText(source.humanDoc)))
        const tags = extractInlineTags(text, source.tags.filter(tag => !previous.has(tag)))
        const fields = { title: source.title, humanDoc, tags, citations: source.citations }
        const result = await writeDocument(fields, source.docId, `"${source.revision}"`)
        if (result.conflict !== undefined) {
          await this.refreshLibrary()
          throw new Error('版本冲突，其他页面已修改这条随记。请复制当前输入，取消后重新编辑。')
        }
        if (source.docId === this.state.source.docId) this.update(initial(result.saved, this.state.load + 1))
      } else {
        await createDocument({ kind: 'memo', title: '', humanDoc, tags: extractInlineTags(text) })
      }
      await this.refreshLibrary()
    } finally {
      this.update({ busy: false })
    }
  }

  private activate(next: Snapshot, view: View) {
    if (this.state.source.reviewStatus !== 'pending') this.previous = this.state.source.docId
    if (view !== 'timeline') sessionStorage.removeItem('timeline')
    localStorage.setItem('document', next.docId)
    this.update({ ...initial(next, this.state.load + 1), view })
  }

  async open(target: DocId | Snapshot, discard = false, view: View = 'doc') {
    if (this.state.busy || this.state.composing) return
    const request = ++this.request
    const id = typeof target === 'string' ? target : target.docId
    const sameVersion = typeof target === 'string' || target.revision === this.state.source.revision
    if (id === this.state.source.docId && sameVersion && !discard) {
      sessionStorage.removeItem('timeline')
      this.update({ view })
      return
    }
    if (!discard) await this.save()
    if (this.saving || this.state.composing || (!discard && this.state.status !== '已保存')) return
    const previous = this.state.draft
    try {
      const next = typeof target === 'string' ? await readDocument(id) : target
      const listed = this.state.library.docs.find(doc => doc.docId === id)
      if (listed?.revision !== next.revision) await this.refreshLibrary()
      if (request !== this.request || this.state.composing || this.saving || this.state.draft !== previous) return
      if (discard && !this.conflict) return
      if (next.reviewStatus === 'archived') {
        this.notify('文稿已在其他页面归档')
        return
      }
      this.conflict = undefined
      this.activate(next, view)
    } catch {
      if (request === this.request) this.update({ error: '读取失败，请重新打开文稿' })
    }
  }
}

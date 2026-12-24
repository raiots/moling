import { reviewBatch, type BatchAction } from './changesets'
import { humanTitle, type DocId, type Manuscript, type Snapshot } from '../domain/document'
import { extractInlineTags, memoText } from '../domain/timeline'
import { archiveScope, mutate, refresh, type DirectoryAction, type Library } from './directory'
import { initial, type Draft, type State, type View } from './writingState'
import { archiveDocument, createDocument, HttpError, loadLibrary, readDocument, writeDocument } from './client'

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
    this.state = { ...initial(source, 0), library, authExpired: false, busy: false, notice: '', view }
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

  expire = () => {
    if (this.state.authExpired) return
    window.clearTimeout(this.timer)
    this.update({ authExpired: true })
  }

  resume = () => {
    this.update({ authExpired: false, error: '' })
    void this.save()
  }

  async sync(checkRuns: boolean, signal: AbortSignal) {
    if (this.saving) await this.saving
    if (signal.aborted || this.state.busy || this.saving) return false
    const { source, library: before } = this.state
    const request = this.request
    const stale = () => this.state.busy || this.saving || source !== this.state.source ||
      request !== this.request || before !== this.state.library
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)])
    const library = await loadLibrary(timeout)
    if (signal.aborted || stale()) return false
    const current = library.docs.find(item => item.docId === source.docId)
    const changed = current ? current.revision !== source.revision : source.reviewStatus !== 'archived'
    const next = checkRuns || changed ? await readDocument(source.docId, timeout) : undefined
    if (signal.aborted || stale()) return false
    if (JSON.stringify(before) !== JSON.stringify(library)) this.update({ library })
    if (!next) return true
    if (this.state.composing && this.state.status === '已保存' && changed) return false
    this.reconcile(next)
    return true
  }

  private markConflict(next: Snapshot) {
    window.clearTimeout(this.timer)
    this.conflict ??= '"' + next.revision + '"'
    this.update({ status: '版本冲突', error: '' })
  }

  reconcile(next: Snapshot) {
    const { source, status, load } = this.state
    if (source.docId !== next.docId || this.saving || this.state.busy) return
    if (next.runs.some(run => !source.runs.some(previous => previous.runId === run.runId))) {
      this.update({ source: { ...source, runs: next.runs } })
      this.notify('收到新的 AI 润色')
    }
    if (source.revision === next.revision) return
    if (status !== '已保存') {
      this.markConflict(next)
      return
    }
    if (this.state.composing) return
    if (JSON.stringify(source.humanDoc) !== JSON.stringify(next.humanDoc)) {
      this.update(initial(next, load + 1))
      return
    }
    const { tags, citations } = next
    this.update({ source: next, draft: { ...this.state.draft, title: humanTitle(next), tags, citations } })
  }

  change(fields: Partial<Draft>) {
    if (this.state.source.reviewStatus === 'archived') return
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
    if (!this.state.authExpired && !this.state.busy && !this.state.composing && this.state.status === '未保存更改' && !this.saving) {
      this.timer = window.setTimeout(() => this.save(), 800)
    }
  }

  async save(force = false) {
    if (this.saving) await this.saving
    if (this.state.authExpired || this.state.busy || this.saving || this.state.composing) return
    if (this.state.status === '已保存' || (this.conflict && !force)) return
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
      const previousTitle = source.reviewStatus === 'pending' && draft.title !== source.title ? source.title : undefined
      const result = await writeDocument(draft, source.docId, this.conflict ?? `"${source.revision}"`, previousTitle)
      if (result.conflict !== undefined) {
        this.conflict = result.conflict
        this.update({ status: '版本冲突' })
        return
      }
      this.conflict = undefined
      const current = this.state.draft
      const saved = current.title === draft.title && current.title !== result.saved.title
        ? { ...current, title: result.saved.title } : current
      this.update({ source: result.saved, draft: saved })
      await this.refreshLibrary()
      this.update({ status: current === draft && this.state.draft === saved ? '已保存' : '未保存更改' })
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) this.expire()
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
      if (!this.state.authExpired) this.notify('目录读取失败，请刷新后重试')
    }
  }

  async reviewBatch(id: string, action: BatchAction) {
    if (this.state.busy || this.state.view !== 'ai') return
    this.request++
    this.update({ busy: true, notice: '' })
    try {
      await reviewBatch(id, action, this.state.library.treeVersion)
    } finally {
      this.update({ busy: false })
      await this.sync(false, AbortSignal.timeout(15000))
    }
  }

  async directory(action: DirectoryAction) {
    if (this.state.busy || this.state.composing) return
    const scope = action.type === 'archive' ? archiveScope(this.state.library, action.id) : undefined
    if (action.type === 'archive' && action.version && action.version !== scope?.treeVersion) {
      this.notify('目录已在其他页面更新，已刷新最新结构')
      return
    }
    await this.save()
    if (this.state.status !== '已保存' || this.state.busy || this.state.authExpired || this.state.composing) return
    if (scope && !scope.matches(this.state.library)) {
      this.notify('目录结构已更新，请重新确认归档范围')
      return
    }
    this.request++
    this.update({ busy: true, notice: '' })
    let open: DocId | undefined
    try {
      const { library, source, notice, open: next } = await mutate(action, this.state.library, this.state.source, this.previous)
      if (source && (this.state.status !== '已保存' || this.state.composing)) {
        this.markConflict(source)
      } else if (source && notice) {
        this.update(initial(source, this.state.load + 1))
      } else if (source) this.update({ source })
      this.update({ library })
      if (notice) this.notify(notice)
      open = next
    } catch (error) {
      if (!this.state.authExpired) this.notify(error instanceof Error ? error.message : '目录操作失败，请重试')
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

  async archiveMemo({ docId, revision, kind }: Pick<Snapshot, 'docId' | 'revision' | 'kind'>) {
    if (kind !== 'memo' || this.state.busy || this.state.view !== 'timeline') return false
    this.request++
    this.update({ busy: true, notice: '' })
    try {
      const result = await archiveDocument(docId, '"' + revision + '"')
      if (result.conflict !== undefined) {
        await this.refreshLibrary()
        this.notify('版本冲突，随记已在其他页面更新，本次未归档。请核对最新内容。')
        return false
      }
      const { source, library } = this.state
      if (source.docId === docId) this.update({ source: result.saved })
      this.update({ library: { ...library, docs: library.docs.filter(item => item.docId !== docId) } })
      await this.refreshLibrary()
      return true
    } catch {
      if (!this.state.authExpired) this.notify('随记归档失败，请重试')
      return false
    } finally {
      this.update({ busy: false })
    }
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
      if (next.reviewStatus === 'archived' && !discard) {
        this.notify('文稿已在其他页面归档')
        return
      }
      this.conflict = undefined
      this.activate(next, view)
    } catch {
      if (!this.state.authExpired && request === this.request) this.update({ error: '读取失败，请重新打开文稿' })
    }
  }
}

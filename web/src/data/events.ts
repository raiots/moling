import type { WritingSession } from './session'

const mutations = [
  'doc.created', 'doc.updated', 'doc.moved', 'doc.approved', 'doc.archived',
  'changeset.created', 'changeset.approved', 'changeset.dismissed', 'changeset.reverted',
  'catalog.updated', 'memo.created', 'memo.updated', 'review.updated', 'run.created',
]

export function connectEvents(session: WritingSession) {
  const stream = new EventSource('/api/events')
  const controller = new AbortController()
  const { signal } = controller
  let timer: number | undefined
  let running = false
  let queued = false
  let checkRuns = false
  let resume: (() => void) | undefined

  function schedule() {
    queued = true
    if (running || timer !== undefined || signal.aborted || resume) return
    const blocked = () => {
      const { busy, composing, status } = session.get()
      return busy || (composing && status === '已保存')
    }
    if (blocked()) {
      resume = session.subscribe(() => {
        if (blocked()) return
        resume?.()
        resume = undefined
        schedule()
      })
      return
    }
    timer = window.setTimeout(sync, 60)
  }

  async function sync() {
    timer = undefined
    queued = false
    running = true
    const includeRuns = checkRuns
    checkRuns = false
    try {
      if (!await session.sync(includeRuns, signal)) {
        queued = true
        checkRuns ||= includeRuns
      }
    } catch {
      // A missed event is reconciled on reconnect, focus or the next mutation.
      checkRuns = true
    } finally {
      running = false
      if (queued) schedule()
    }
  }

  function catchUp() {
    checkRuns = true
    schedule()
  }
  stream.addEventListener('connected', catchUp)
  stream.addEventListener('error', catchUp)
  for (const type of mutations) {
    stream.addEventListener(type, type === 'run.created' ? catchUp : schedule)
  }
  window.addEventListener('focus', catchUp, { signal })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) catchUp()
  }, { signal })
  return () => {
    controller.abort()
    resume?.()
    stream.close()
    window.clearTimeout(timer)
  }
}

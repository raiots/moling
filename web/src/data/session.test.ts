// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { approveDocument, readDocument } from './client'
import { displayTitle, humanFields, type Snapshot } from '../domain/document'
import { mergedMarkdown } from '../domain/review'
import sample from '../../../fixtures/sample.json'
import legacy from '../../../fixtures/ai-inbox-1.json'
import { WritingSession } from './session'
import { archiveScope, refresh } from './directory'

declare const jsdom: { reconfigure(options: { url: string }): void }

const source = sample as Snapshot
const library = { changes: [], docs: [], treeVersion: 'tree-1' }

it('merges new polish without touching the dirty manuscript or incrementing load', () => {
  const session = new WritingSession({ ...source, runs: [] }, library)
  session.compose(true)
  session.change({ title: 'local' })
  const before = session.get()
  session.reconcile(source)
  expect(session.get().draft).toBe(before.draft)
  expect(session.get().load).toBe(before.load)
  expect(session.get().source.runs).toEqual(source.runs)
  expect(session.get().notice).toBe('收到新的 AI 润色')
  expect(session.get().status).toBe('未保存更改')
})

it('preserves dirty input and the base revision on remote changes', () => {
  const session = new WritingSession(source, library)
  session.change({ title: 'local' })
  session.reconcile({ ...source, revision: 'rev-2', title: 'remote' })
  expect(session.get().draft.title).toBe('local')
  expect(session.get().source.revision).toBe(source.revision)
  expect(session.get().status).toBe('版本冲突')
  session.change({ title: 'still local' })
  expect(session.get().status).toBe('版本冲突')
})

it('syncs clean documents while preserving the editor on metadata-only changes', () => {
  const session = new WritingSession(source, library)
  session.reconcile({ ...source, revision: 'rev-2', parentId: 'draft' })
  expect(session.get().load).toBe(0)
  expect(session.get().source.parentId).toBe('draft')
  session.reconcile({ ...source, revision: 'rev-3', title: 'remote' })
  expect(session.get().draft.title).toBe('remote')
  expect(session.get().status).toBe('已保存')
})

it('checks the original subtree against the library refreshed during the pre-archive save', () => {
  const root = { ...source, hasPolish: true, excerpt: '' }
  const child = { ...root, docId: 'child', parentId: root.docId }
  const leaf = { ...root, docId: 'leaf', parentId: child.docId }
  const other = { ...root, docId: 'other' }
  const before = { changes: [], treeVersion: 'tree-1', docs: [root, child, leaf, other] }
  const scope = archiveScope(before, root.docId)
  const saved = { ...root, revision: 'rev-2' }
  const after = { changes: [], treeVersion: 'tree-2', docs: [saved, child, leaf, other] }
  expect(scope.treeVersion).toBe('tree-1')
  expect(scope.matches(after)).toBe(true)
  expect(scope.matches({ ...after, docs: [saved, child, leaf, { ...other, parentId: child.docId }] })).toBe(false)
  expect(scope.matches({ ...after, docs: [saved, child, other] })).toBe(false)
  expect(scope.matches({ ...after, docs: [saved, child, { ...other, parentId: child.docId }] })).toBe(false)
  expect(scope.matches({ ...after, docs: [other] })).toBe(false)
})

it('keeps the AI heading out of the human draft on load and metadata refresh', () => {
  const session = new WritingSession(legacy as Snapshot, library)
  const proposal = session.get().source
  expect(proposal).toMatchObject({ title: '', aiTitle: legacy.title, humanMarkdown: '' })
  expect(displayTitle(session.get().draft, proposal)).toBe(legacy.title)
  expect(proposal.humanDoc.content).toEqual([])
  expect(proposal.runs[0]?.groups[0]?.outputs[0]?.text).toBe(legacy.humanDoc.content[0]!.content[0]!.text)
  expect(humanFields(session.get().draft).humanMarkdown).toBe('')
  session.reconcile({ ...proposal, revision: 'rev-2', reviewStatus: 'approved' })
  expect(session.get().draft.title).toBe('')
  expect(session.get().source.title).toBe(proposal.title)
  expect(humanFields(session.get().draft).humanMarkdown).toBe('')
  session.compose(true)
  session.change({ title: 'Local heading' })
  expect(humanFields(session.get().draft).humanMarkdown).toBe('# Local heading')
})

async function withServer(check: (origin: string) => Promise<void>) {
  const temp = await mkdtemp(join(tmpdir(), 'moling-session-'))
  const binary = join(temp, 'kb')
  const previous = location.href
  try {
    execFileSync('go', ['build', '-o', binary, './cmd/kb'], { cwd: '..', timeout: 30000 })
    const server = spawn(binary, [], { cwd: '..', env: {
      ...process.env, KB_ADDR: '127.0.0.1:0', KB_DATA_DIR: join(temp, 'data'), KB_FIXTURES_DIR: 'fixtures',
      KB_ADMIN_PASSWORD: '', KB_ADMIN_PASSWORD_HASH: '',
    } })
    try {
      const [line] = await once(server.stderr, 'data', { signal: AbortSignal.timeout(5000) })
      const origin = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (!origin) throw new Error('Missing server address')
      jsdom.reconfigure({ url: origin })
      await check(origin)
    } finally {
      if (server.exitCode === null && server.kill()) await once(server, 'exit')
    }
  } finally {
    jsdom.reconfigure({ url: previous })
    await rm(temp, { recursive: true, force: true })
  }
}

it('exports only the human addition after patching a legacy or new AI draft', () => withServer(async origin => {
  const response = await fetch(origin + '/api/proposals', {
    method: 'POST', body: JSON.stringify({ title: 'AI heading', markdown: 'AI body' }),
  })
  expect(response.status).toBe(201)
  const proposal: Snapshot = await response.json()
  for (const doc of [await readDocument('ai-inbox-1'), proposal]) {
    const text = doc.runs[0]!.groups[0]!.outputs[0]!.text
    const patch = (markdown: string) => fetch(origin + '/api/docs/' + doc.docId + '/blocks', {
      method: 'PATCH', headers: { 'If-Match': '"' + doc.revision + '"' },
      body: JSON.stringify({ operations: [{ op: 'insert_after', markdown }] }),
    })
    expect((await patch(text)).status).toBe(400)
    expect((await patch('Original')).status).toBe(200)
    const { draft, source } = new WritingSession(await readDocument(doc.docId), library).get()
    expect(humanFields(draft).humanMarkdown).toBe('Original')
    expect(source.humanMarkdown).toBe('Original')
    expect(mergedMarkdown(displayTitle(draft, source), draft.humanDoc, source.runs)).toBe('# ' + doc.aiTitle + '\n\nOriginal\n\n' + text)
  }
}), 45000)

it('uses the title returned by the server after saving an echoed AI heading', () => withServer(async () => {
  const pending = await readDocument('ai-inbox-1')
  const session = new WritingSession(pending, await refresh())
  session.change({ title: legacy.title })
  await session.save()
  expect(session.get()).toMatchObject({ status: '已保存', draft: { title: '' }, source: { title: '', aiTitle: legacy.title } })
  expect(humanFields(session.get().draft).humanMarkdown).toBe('')
}), 45000)

it('retains typing during an approval 412 and retries against the refreshed revision', () => withServer(async () => {
  const id = 'ai-inbox-1'
  const pending = await readDocument(id)
  const session = new WritingSession(pending, await refresh())
  await approveDocument(id, '"' + pending.revision + '"')
  const local = { type: 'doc', content: [{ type: 'paragraph', attrs: { id: 'local' }, content: [{ type: 'text', text: 'Keep this text' }] }] }
  const unsubscribe = session.subscribe(() => {
    if (!session.get().busy) return
    unsubscribe()
    session.change({ humanDoc: local })
  })
  await session.directory({ type: 'approve', id })
  expect(session.get()).toMatchObject({ status: '版本冲突', load: 0, source: { revision: pending.revision } })
  expect(session.get().draft.humanDoc).toBe(local)
  await session.save(true)
  expect(session.get().status).toBe('已保存')
  expect((await readDocument(id)).humanDoc).toEqual(local)
}), 45000)

import type { Summary } from '../domain/document'
import { json, submit } from './client'

export type BatchAction = 'approve' | 'dismiss' | 'revert'

export type ChangeSet = {
  id: string
  title: string
  actor: string
  createdAt: string
  reason: string
  status: 'pending' | 'approved' | 'dismissed' | 'reverted'
  preview: Summary[]
  operations: {
    op: 'create_doc' | 'move' | 'archive'
    title?: string
    tempId?: string
    docId?: string
    parentId?: string
    parentTempId?: string
    index?: number
  }[]
}

export async function reviewBatch(id: string, action: BatchAction, version: string) {
  const path = '/api/changesets/' + encodeURIComponent(id) + '/' + action
  await json(await submit(path, 'POST', {}, action === 'approve' ? version : undefined))
}

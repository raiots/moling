import { useState, type DragEvent } from 'react'
import type { WritingSession } from '../data/session'
import type { Summary } from '../domain/document'
import { dropPosition, type DropZone } from '../domain/tree'

type Target = string | null
type Hit = { target: Target; zone: DropZone }

function hitZone(event: DragEvent, target: Target): DropZone {
  if (target === null) return 'inside'
  const bounds = event.currentTarget.getBoundingClientRect()
  const ratio = (event.clientY - bounds.top) / bounds.height
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
}

export function useTreeDrag(docs: Summary[], session: WritingSession, reveal: (id: Target) => void) {
  const [source, setSource] = useState<string>()
  const [hit, setHit] = useState<Hit>()
  function move(id: string, target: Target, zone: DropZone) {
    const position = dropPosition(docs, id, target, zone)
    if (!position) return
    reveal(position.parentId)
    void session.directory({ type: 'move', id, target, zone })
  }
  function finish() {
    setSource(undefined)
    setHit(undefined)
  }
  function events(target: Target) {
    return {
      'data-drop': hit?.target === target ? hit.zone : undefined,
      onDragStart(event: DragEvent) {
        if (!target) return
        event.dataTransfer.setData('application/x-moling-page', target)
        event.dataTransfer.effectAllowed = 'move'
        setSource(target)
      },
      onDragEnd: finish,
      onDragOver(event: DragEvent) {
        if (!source) return
        const zone = hitZone(event, target)
        if (!dropPosition(docs, source, target, zone)) {
          setHit(undefined)
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        if (hit?.target !== target || hit.zone !== zone) setHit({ target, zone })
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHit(undefined)
      },
      onDrop(event: DragEvent) {
        event.preventDefault()
        if (source) move(source, target, hitZone(event, target))
        finish()
      },
    }
  }
  return { source, events, move }
}

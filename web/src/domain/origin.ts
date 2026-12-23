import type { JSONContent } from '@tiptap/core'

type Mark = NonNullable<JSONContent['marks']>[number]

export function sameMark(a: Mark, b: Mark | undefined) {
  if (a.type !== b?.type) return false
  const attrs = a.attrs ?? {}
  const other = b.attrs ?? {}
  return Object.keys(attrs).length === Object.keys(other).length && Object.keys(attrs).every(key => attrs[key] === other[key])
}

export function withoutOrigins(content: JSONContent[]) {
  const result: JSONContent[] = []
  for (const child of content) {
    const marks = (child.marks ?? []).filter(mark => mark.type !== 'externalPaste')
    const previous = result.at(-1)
    if (child.type === 'text' && child.text && previous?.type === 'text' && previous.text &&
      previous.marks?.length === marks.length && marks.every((mark, i) => sameMark(mark, previous.marks?.[i]))) {
      previous.text += child.text
    } else {
      result.push({ ...child, marks })
    }
  }
  return result
}

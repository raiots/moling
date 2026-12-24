export type DiffSegment = { type: 'equal' | 'del' | 'ins'; text: string }

function tokens(text: string) {
  return text.match(/[\p{Script=Latin}\p{M}\d_]+|\s+|./gu) ?? []
}

export function diffText(before: string, after: string): DiffSegment[] {
  if (before === after) return before ? [{ type: 'equal', text: before }] : []
  const parts: DiffSegment[] = []
  function append(type: DiffSegment['type'], text: string) {
    if (!text) return
    const prev = parts.at(-1)
    if (prev?.type === type) prev.text += text
    else parts.push({ type, text })
  }
  function replace() {
    append('del', before)
    append('ins', after)
    return parts
  }
  if (!before || !after || before.length + after.length > 16000) return replace()
  const a = tokens(before)
  const b = tokens(after)
  const width = b.length + 1
  if (width * (a.length + 1) > 250000) return replace()
  const lengths = new Uint16Array(width * (a.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const k = i * width + j
      lengths[k] = a[i] === b[j] ? lengths[k + width + 1]! + 1 : Math.max(lengths[k + width]!, lengths[k + 1]!)
    }
  }
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    const k = i * width + j
    if (a[i] === b[j]) {
      append('equal', a[i++]!)
      j++
    } else if (lengths[k + width]! >= lengths[k + 1]!) append('del', a[i++]!)
    else append('ins', b[j++]!)
  }
  append('del', a.slice(i).join(''))
  append('ins', b.slice(j).join(''))
  return parts
}

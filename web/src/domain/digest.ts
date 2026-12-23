import { withoutOrigins } from './origin'
import type { JSONContent } from '@tiptap/core'
import { sha256Hex } from './sha256'

// 仅序列化正文和格式。转义两个分隔符以匹配 Go 的 JSON 编码，段落 ID 另行匹配。
export function canonicalParagraph(node: JSONContent): string {
  if (node.type !== 'paragraph') throw new Error('仅支持普通段落')
  const content = withoutOrigins(node.content ?? []).map(child => {
    if (child.type === 'inlineMath') return ['inlineMath', child.attrs?.latex]
    if (child.type === 'hardBreak') return ['hardBreak']
    if (child.type !== 'text' || !child.text) throw new Error('段落内容无效')
    const marks = (child.marks ?? []).map(mark =>
      mark.type === 'link' ? ['link', mark.attrs?.href, mark.attrs?.title ?? null] : [mark.type],
    )
    marks.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    return ['text', child.text, marks]
  })
  return JSON.stringify(content).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
}

export async function paragraphDigest(node: JSONContent): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalParagraph(node))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return 'sha256:' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

export function paragraphDigestSync(node: JSONContent): string {
  return 'sha256:' + sha256Hex(canonicalParagraph(node))
}

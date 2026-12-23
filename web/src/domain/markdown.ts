import { sameMark, withoutOrigins } from './origin'
import type { JSONContent } from '@tiptap/core'
import { isSafeHref } from './links'

type Mark = NonNullable<JSONContent['marks']>[number]

function escapeText(text: string) {
  return text.replace(/[\\*_[\]`~<>]/g, '\\$&')
    .replace(/^(#{1,6}|[+-]|={2,}|-{2,})(?=\s|$)/gm, '\\$1')
    .replace(/^(\d+)([.)])(?=\s)/gm, '$1\\$2')
}

function ticks(text: string, minimum: number) {
  let size = minimum
  for (const match of text.matchAll(/`+/g)) size = Math.max(size, match[0].length + 1)
  return '`'.repeat(size)
}

function wrap(mark: Mark, text: string) {
  switch (mark.type) {
    case 'bold': return `**${text}**`
    case 'italic': return `*${text}*`
    case 'strike': return `~~${text}~~`
    case 'underline': return `<u>${text}</u>`
    case 'code': {
      const fence = ticks(text, 1)
      const pad = /^`|`$|^ .* $/.test(text) ? ' ' : ''
      return fence + pad + text + pad + fence
    }
    case 'link': {
      const href = mark.attrs?.href
      if (!isSafeHref(href)) return text
      const title = mark.attrs?.title
      const suffix = title ? ` "${title.replace(/["\\]/g, '\\$&')}"` : ''
      return `[${text}](${href.replace(/[()]/g, '\\$&')}${suffix})`
    }
    default: return text
  }
}

function inline(nodes: JSONContent[], depth: number): string {
  let result = ''
  for (let i = 0; i < nodes.length;) {
    const node = nodes[i++]!
    const mark = node.marks?.[depth]
    if (node.type === 'hardBreak') result += '  \n'
    else if (node.type === 'inlineMath') result += '$' + node.attrs?.latex + '$'
    else if (!mark) result += escapeText(node.text ?? '')
    else if (mark.type === 'code') result += wrap(mark, node.text ?? '')
    else {
      const start = i - 1
      while (i < nodes.length && sameMark(mark, nodes[i]!.marks?.[depth])) i++
      const text = inline(nodes.slice(start, i), depth + 1)
      result += text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, before, body, after) =>
        body ? before + wrap(mark, body) + after : text)
    }
  }
  return result
}

function block({ type, attrs, content = [] }: JSONContent): string {
  switch (type) {
    case 'heading': return '#'.repeat(attrs?.level ?? 1) + ' ' + inline(withoutOrigins(content), 0)
    case 'paragraph': return inline(withoutOrigins(content), 0)
    case 'blockMath': return '$$\n' + attrs?.latex + '\n$$'
    case 'horizontalRule': return '---'
    case 'codeBlock': {
      const code = content.map(n => n.text).join('')
      const fence = ticks(code, 3)
      const language = String(attrs?.language ?? '').replace(/[`\r\n]/g, '')
      return `${fence}${language}\n${code}\n${fence}`
    }
    case 'blockquote': return content.map(block).join('\n\n').replace(/^/gm, '> ')
    case 'orderedList':
    case 'bulletList': return content.map((item, index) => {
      const prefix = type === 'bulletList' ? '- ' : `${(attrs?.start ?? 1) + index}. `
      return prefix + block(item).replaceAll('\n', '\n' + ' '.repeat(prefix.length))
    }).join('\n')
    case 'listItem':
    case 'doc': return content.map(block).join('\n\n')
    default: throw new Error('不支持的文稿节点')
  }
}

export function humanMarkdown(title: string, doc: JSONContent): string {
  return [title ? '# ' + escapeText(title) : '', block(doc)].filter(Boolean).join('\n\n')
}

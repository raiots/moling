export function isSafeHref(href: unknown): href is string {
  if (typeof href !== 'string' || !href || /[\s\p{Cc}\\<>"]/u.test(href)) return false
  if (/^(?:mailto|tel):.+$/i.test(href)) return true
  if (/^https?:\/\/[^/?#]/i.test(href)) return URL.canParse(href)
  return !href.startsWith('//') && !href.split(/[/?#]/, 1)[0]!.includes(':')
}

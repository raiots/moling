import DOMPurify from 'dompurify'
import { isSafeHref } from '../domain/links'

export function sanitizePaste(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'div', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike',
      'a', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    ALLOWED_ATTR: ['href', 'title', 'start', 'type', 'data-origin', 'data-moling-copy', 'data-math', 'data-latex'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM: true,
  })
  if (!fragment) return document.createElement('div')
  fragment.querySelectorAll('[href]').forEach(element => {
    if (!isSafeHref(element.getAttribute('href'))) element.removeAttribute('href')
  })
  fragment.querySelectorAll('ol[start]').forEach(list => {
    if (!/^-?\d+$/u.test(list.getAttribute('start')!)) list.removeAttribute('start')
  })
  return fragment
}

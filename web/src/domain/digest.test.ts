import { expect, test } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import UniqueID from '@tiptap/extension-unique-id'
import sample from '../../../fixtures/sample.json'
import { canonicalParagraph, paragraphDigest, paragraphDigestSync } from './digest'

test('restores fixtures with StarterKit and UniqueID and links duplicate paragraphs independently', async () => {
  const schema = getSchema([StarterKit, UniqueID.configure({ types: ['paragraph'] })])
  const doc = schema.nodeFromJSON(sample.humanDoc)
  doc.check()
  const paragraphs = sample.humanDoc.content
  expect(doc.childCount).toBe(3)
  expect(paragraphs.map((_, i) => doc.child(i).attrs.id)).toEqual(['p1', 'p2', 'p3'])
  expect('# ' + sample.title + '\n\n' + doc.textBetween(0, doc.content.size, '\n\n')).toBe(sample.humanMarkdown)
  const groups = sample.runs[0]!.groups
  expect(groups.map(g => g.sources[0]!.id)).toEqual(['p1', 'p3'])
  expect(doc.child(0).textContent).toBe(doc.child(2).textContent)
  for (const group of groups) {
    const source = group.sources[0]!
    const paragraph = paragraphs.find(p => p.attrs.id === source.id)!
    expect(paragraph.content[0]!.text).toBe(source.snapshotText)
    expect(await paragraphDigest(paragraph)).toBe(source.digest)
    expect(paragraphDigestSync(paragraph)).toBe(source.digest)
  }
})

test('hashes formatting and whitespace but ignores UI attributes and mark order', () => {
  const paragraph = (text: string, marks: string[]) => ({
    type: 'paragraph', content: [{ type: 'text', text, marks: marks.map(type => ({ type })) }],
  })
  const plain = paragraph('正文', [])
  expect(canonicalParagraph(plain)).toBe('[["text","正文",[]]]')
  expect(canonicalParagraph({ ...plain, attrs: { id: 'new', focused: true } })).toBe(canonicalParagraph(plain))
  expect(canonicalParagraph(paragraph('正文 ', []))).not.toBe(canonicalParagraph(plain))
  expect(canonicalParagraph(paragraph('正文', ['bold']))).not.toBe(canonicalParagraph(plain))
  expect(canonicalParagraph(paragraph('正文', ['bold', 'italic'])))
    .toBe(canonicalParagraph(paragraph('正文', ['italic', 'bold'])))
})

test('matches Go digests for links, hard breaks, and special characters', async () => {
  const digest = await paragraphDigest({
    type: 'paragraph',
    content: [
      {
        type: 'text', text: '<机翼>&\u2028',
        marks: [{ type: 'link', attrs: { href: '/a?b=1&c=2' } }, { type: 'bold' }],
      },
      { type: 'hardBreak' },
    ],
  })
  expect(digest).toBe('sha256:6f67b45bcf4b9f6bb148ac24926cf860aa28af48e7ad0d5aa69e69392a73cdb3')
})

test('matches Web Crypto UTF-8 digests synchronously', async () => {
  for (const text of ['A', '　 <载荷>&\u2028\u2029', 'e\u0301', '✈️'.repeat(1000)]) {
    const paragraph = { type: 'paragraph', content: [
      { type: 'text', text, marks: [{ type: 'bold' }, { type: 'link', attrs: { href: '/a?b=1&c=2' } }] },
      { type: 'hardBreak' },
    ] }
    expect(paragraphDigestSync(paragraph)).toBe(await paragraphDigest(paragraph))
  }
})

test('matches Go formatting digests across text splits caused by paste provenance', async () => {
  const marks = [{ type: 'link', attrs: { href: '/a?b=1&c=2' } }, { type: 'bold' }]
  const paragraph = { type: 'paragraph', content: [
    { type: 'text', text: '<机', marks },
    { type: 'text', text: '翼>&\u2028', marks: [{ type: 'externalPaste' }, ...marks] },
    { type: 'hardBreak' },
  ] }
  const digest = 'sha256:6f67b45bcf4b9f6bb148ac24926cf860aa28af48e7ad0d5aa69e69392a73cdb3'
  expect(await paragraphDigest(paragraph)).toBe(digest)
  expect(paragraphDigestSync(paragraph)).toBe(digest)
})

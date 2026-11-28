import test from 'node:test'
import assert from 'node:assert/strict'
import { projectEditorRichText, serializeEditorRichText } from '../src/studio/rich-text.js'

const paragraph = text => ({ type: 'paragraph', inlines: [{ text }] })

test('supported rich text projects to a bounded graphical model and round-trips semantically', () => {
  const source = '## Heading\n\nBeginning **bold** and *emphasis* with `code`, [an HTTPS link](https://example.com/search?q=berry+mark), and a break.  \nNext line.'
  const projected = projectEditorRichText(source)
  assert.equal(projected.editable, true, projected.reason)
  assert.equal(projected.blocks[0].type, 'heading')
  assert.equal(projected.blocks[0].level, 2)
  assert.equal(projected.blocks[1].inlines.at(-1).text.endsWith('Next line.'), true)
  const serialized = serializeEditorRichText(projected)
  assert.ok(serialized.includes('https://example.com/search?q=berry+mark'))
  assert.deepEqual(projectEditorRichText(serialized), projected)
})

test('serialization escapes reserved prose while preserving text and formatting', () => {
  const model = {
    blocks: [
      paragraph('# not a heading\n1. not an ordered list\n2) also not a list\n*literal* [literal] <tag> ~~literal~~'),
      { type: 'heading', level: 3, inlines: [{ text: 'Safe', bold: true }, { text: ' ' }, { text: 'a`b', code: true }] }
    ]
  }
  assert.throws(() => serializeEditorRichText({
    blocks: [{ type: 'paragraph', inlines: [{ text: 'Bold ', bold: true }] }]
  }), /round-trip/)
  const source = serializeEditorRichText(model)
  assert.ok(source.includes('\\# not a heading'))
  assert.ok(source.includes('1\\. not an ordered list'))
  assert.ok(source.includes('2\\) also not a list'))
  const roundTripped = projectEditorRichText(source)
  assert.equal(roundTripped.editable, true, roundTripped.reason)
  assert.deepEqual(roundTripped.blocks[0], model.blocks[0])
  assert.deepEqual(roundTripped.blocks[1].inlines, [
    { text: 'Safe', bold: true },
    { text: ' ' },
    { text: 'a`b', code: true }
  ])
})

test('links and inline code are serialized without corrupting URL characters or backticks', () => {
  const model = {
    blocks: [{
      type: 'paragraph',
      inlines: [
        { text: 'search', link: 'https://example.com/search?q=berry+mark' },
        { text: ' and ' },
        { text: '`tick`', code: true }
      ]
    }]
  }
  const source = serializeEditorRichText(model)
  assert.ok(source.includes('[search](https://example.com/search?q=berry+mark)'))
  assert.ok(source.includes('`` `tick` ``'))
  assert.deepEqual(projectEditorRichText(source), { editable: true, blocks: model.blocks })
})

test('approved block quotations and flat lists project, edit, and round-trip without a second serializer', () => {
  const source = '> A **faithful** quotation\n> with a second line\n\n- First item\n- Second *emphasized* item\n\n1. Observe\n2. Respond with `code`'
  const projected = projectEditorRichText(source)
  assert.equal(projected.editable, true, projected.reason)
  assert.deepEqual(projected.blocks.map(block => block.type), ['blockquote', 'list', 'list'])
  assert.equal(projected.blocks[1].ordered, false)
  assert.equal(projected.blocks[2].ordered, true)
  assert.equal(projected.blocks[1].items.length, 2)
  for (const segment of projected.blocks[1].items[1].inlines.slice(0, 2)) {
    segment.link = 'https://example.com/study'
  }
  const serialized = serializeEditorRichText(projected)
  assert.ok(serialized.includes('> A **faithful** quotation'))
  assert.ok(serialized.includes('- [Second *emphasized*](https://example.com/study) item'))
  assert.ok(serialized.includes('2. Respond with `code`'))
  assert.deepEqual(projectEditorRichText(serialized), projected)
})

test('unsupported or ambiguous source is explicitly read-only instead of normalized', () => {
  for (const source of [
    '- parent\n  - nested child',
    '- [ ] task item',
    '3. starts at three',
    '> first paragraph\n>\n> second paragraph',
    '```\ncode fence\n```',
    '<div>HTML</div>',
    '<!-- editorial comment -->\nparagraph',
    '# Level-one heading',
    '![image](https://example.com/image.png)',
    '**`combined code`**'
  ]) {
    const projected = projectEditorRichText(source)
    assert.equal(projected.editable, false, source)
    assert.equal(typeof projected.reason, 'string')
    assert.deepEqual(projected.blocks, [])
  }
})

test('malformed graphical models and unsafe links are rejected', () => {
  for (const model of [
    null,
    { blocks: {} },
    { blocks: [null] },
    { blocks: [{ type: 'quote', inlines: [] }] },
    { blocks: [{ type: 'heading', level: 1, inlines: [] }] },
    { blocks: [{ type: 'list', ordered: 'no', items: [] }] },
    { blocks: [{ type: 'list', ordered: false, items: {} }] },
    { blocks: [{ type: 'list', ordered: false, items: [null] }] },
    { blocks: [{ type: 'list', ordered: false, items: [{}] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 42 }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad', bold: 'yes' }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad', code: true, bold: true }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad', code: true, link: 'https://example.com' }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad', link: 'javascript:alert(1)' }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad', link: 'not a URL' }] }] },
    { blocks: [{ type: 'paragraph', inlines: [{ text: 'bad\ncode', code: true }] }] }
  ]) {
    assert.throws(() => serializeEditorRichText(model))
  }
})

test('empty rich text has one safe graphical paragraph and serializes to an empty body', () => {
  const projected = projectEditorRichText('')
  assert.deepEqual(projected, { editable: true, blocks: [{ type: 'paragraph', inlines: [] }] })
  assert.equal(serializeEditorRichText(projected), '')
})

test('existing mixed-format hyperlinks round-trip with one link including whitespace', () => {
  const source = 'Prefix [ordinary **bold** and *italic*](https://example.com/path) suffix'
  const editable = projectEditorRichText(source)
  assert.equal(editable.editable, true)
  assert.equal(serializeEditorRichText(editable), source)
  assert.deepEqual(projectEditorRichText(serializeEditorRichText(editable)), editable)
})

test('graphical paragraphs reject unrepresentable text instead of producing unsupported Markdown or dropping characters', () => {
  for (const text of ['    Indented paragraph', '\tTabbed paragraph', 'Before\n\n\nAfter', 'Before\n  indented continuation']) {
    assert.throws(() => serializeEditorRichText({ blocks: [paragraph(text)] }), /round-trip|represent/)
  }
})

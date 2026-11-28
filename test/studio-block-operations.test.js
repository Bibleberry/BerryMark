import test from 'node:test'
import assert from 'node:assert/strict'
import { BLOCK_TYPES, buildBlockOperations, creationSpec, normalizedFields, reconcileBlockDraft } from '../src/studio/browser/block-operations.js'

const digest = 'a'.repeat(64)
const rich = [{ type: 'paragraph', inlines: [{ text: 'Rich body' }] }]

test('creation specs provide all nine safe incomplete structures without caller-managed semantic IDs', () => {
  assert.deepEqual(BLOCK_TYPES.map(([type]) => type), ['CB1', 'CB2', 'CB3', 'CB4', 'CB5', 'CB6', 'CB7', 'CB8', 'CB9'])
  for (const [type] of BLOCK_TYPES) {
    const spec = creationSpec(type)
    assert.equal(spec.type, type)
    assert.equal(spec.id, undefined)
    assert.equal(typeof spec.idHint, 'string')
    if (type === 'CB5') assert.equal(spec.cards.length, 1)
    if (type === 'CB6') assert.equal(spec.steps.length, 2)
    if (type === 'CB7') assert.equal(spec.choices.length, 0)
  }
})

test('nested additions, updates, removals, and reorder operations form one digest-bound transaction', () => {
  const block = {
    id: 'cards', type: 'CB5',
    cards: [
      { id: 'one', fields: { Title: 'One', Body: 'First' } },
      { id: 'two', fields: { Title: 'Two' } }
    ]
  }
  const data = {
    cards: [
      { id: 'two', fields: normalizedFields('CARD', { Title: 'Two updated' }) },
      { id: 'one', fields: normalizedFields('CARD', { Title: 'One', Body: 'First' }) },
      { id: null, draftKey: 'new-card', fields: normalizedFields('CARD', { Title: 'Three' }) }
    ]
  }
  const operations = buildBlockOperations(block, data, digest)
  assert.deepEqual(operations.map(item => item.operation), ['nested.move', 'nested.update', 'nested.add'])
  assert.deepEqual(operations[0].payload, { blockId: 'cards', reference: 'two', index: 0, expectedTargetDigest: digest })
  assert.deepEqual(operations[1].payload.changes, { fields: { Title: 'Two updated' } })
  assert.equal(operations[2].payload.index, 2)
  assert.equal(operations[2].payload.spec.id, undefined)
  assert.equal(operations[2].payload.spec.fields.Body, null)
})

test('comparison operations repair missing sections, preserve rich boundaries, and remove an optional footer', () => {
  const block = { id: 'comparison', type: 'CB4', left: null, right: { title: 'Right', body: 'Old' }, footer: 'Remove me' }
  const data = {
    left: { title: 'Left' }, right: { title: 'Right updated' }, footer: null,
    rich: { left: rich, right: rich }
  }
  const operations = buildBlockOperations(block, data, digest)
  assert.deepEqual(operations.map(item => item.operation), [
    'nested.add', 'richText.update', 'block.update', 'richText.update', 'nested.remove'
  ])
  assert.equal(operations[0].payload.spec.type, 'LEFT')
  assert.equal(operations[0].payload.spec.body, '')
  assert.deepEqual(operations[1].payload.model, { blocks: rich })
  assert.equal(operations.at(-1).payload.reference, 'FOOTER')
})

test('sequence, reflection, and deeper-study drafts retain their registered field phases and nested kinds', () => {
  const sequence = buildBlockOperations(
    { id: 'sequence', type: 'CB6', fields: {}, steps: [] },
    {
      fields: normalizedFields('CB6', { Cycle: true, 'Return Caption': 'Return', Conclusion: 'Done' }),
      steps: [{ id: null, draftKey: 'step', fields: normalizedFields('STEP', { Title: 'One', Body: 'First' }) }]
    },
    digest
  )
  assert.deepEqual(sequence.map(item => item.operation), ['block.update', 'nested.add'])
  assert.deepEqual(sequence[0].payload.changes.fields, { Cycle: true, 'Return Caption': 'Return', Conclusion: 'Done' })
  assert.equal(sequence[1].payload.spec.type, 'STEP')

  const reflection = buildBlockOperations(
    { id: 'reflection', type: 'CB7', fields: { Question: 'Old' }, choices: [] },
    { fields: normalizedFields('CB7', { Question: 'New', Closing: 'Closing' }), choices: [] },
    digest
  )
  assert.deepEqual(reflection[0].payload.changes.fields, { Question: 'New', Closing: 'Closing' })

  const study = buildBlockOperations(
    { id: 'study', type: 'CB8', title: 'Old', body: 'Old', scriptures: [] },
    {
      title: 'New', rich: { body: rich },
      scriptures: [{ id: null, draftKey: 'scripture', fields: normalizedFields('SCRIPTURE', { Reference: 'John 11:35' }) }]
    },
    digest
  )
  assert.deepEqual(study.map(item => item.operation), ['block.update', 'richText.update', 'nested.add'])
  assert.equal(study[2].payload.spec.type, 'SCRIPTURE')
})

test('plain statements and prayer submit text without Markdown interpretation', () => {
  const statement = buildBlockOperations(
    { id: 'statement', type: 'CB3', fields: { Text: 'Old' } },
    { fields: normalizedFields('CB3', { Text: '**Literal**', Label: null }) }, digest
  )
  assert.deepEqual(statement[0].payload.changes.fields, { Text: '**Literal**' })
  const prayer = buildBlockOperations(
    { id: 'prayer', type: 'CB9', text: 'Old' },
    { text: 'First *literal* paragraph.\n\nSecond paragraph.' }, digest
  )
  assert.equal(prayer[0].operation, 'block.update')
  assert.equal(prayer[0].payload.changes.text.includes('*literal*'), true)
})

const card = (id, title, body) => ({ id, fields: normalizedFields('CARD', { Title: title, Body: body }) })
const cards = items => ({ id: 'cards', type: 'CB5', cards: items, rich: {}, richReasons: {} })

test('rebase retains independent nested edits, insertions and reorder without reminting IDs', () => {
  const one = card('one', 'One', 'Original body')
  const two = card('two', 'Two')
  const newDraft = { ...card(null, 'Local addition'), draftKey: 'new-card' }
  const added = card('existing-new-id', 'Current addition')
  const baseline = cards([one, two])
  const local = cards([two, card('one', 'Local title', one.fields.Body), newDraft])
  const current = cards([one, two, added])
  current.cards[0] = card('one', 'One', 'Current body')

  const { data, conflicts } = reconcileBlockDraft(baseline, local, current)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(data.cards, [two, card('one', 'Local title', 'Current body'), added, newDraft])
  const operations = buildBlockOperations(current, data, digest)
  assert.deepEqual(operations.map(entry => entry.operation), ['nested.move', 'nested.update', 'nested.add'])
  assert.equal(operations[1].payload.reference, 'one')
  assert.deepEqual(operations[1].payload.changes.fields, { Title: 'Local title' })
  assert.equal(operations[2].payload.spec.id, undefined)
})

test('rebase exposes a locally edited deleted item without silently restoring its ID', () => {
  const one = card('one', 'One')
  const two = card('two', 'Two')
  const baseline = cards([one, two])
  const local = cards([card('one', 'My title'), two])
  const current = cards([two])

  const { conflicts } = reconcileBlockDraft(baseline, local, current)
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].label, 'cards · one · removed from current block')
  assert.equal(conflicts[0].draft.Title, 'My title')
  assert.equal(conflicts[0].canKeepDraft, false)
  const result = reconcileBlockDraft(baseline, local, current, new Map([[conflicts[0].key, 'current']]))
  assert.deepEqual(result, { data: current, conflicts: [] })
})

test('a deliberate draft resolution overrides only the overlapping nested field', () => {
  const baseline = cards([card('one', 'Original title', 'Original body')])
  const local = cards([card('one', 'My title', 'Original body')])
  const current = cards([card('one', 'Current title', 'Current body')])
  const { conflicts } = reconcileBlockDraft(baseline, local, current)
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].label, 'cards · one · Title')

  const result = reconcileBlockDraft(baseline, local, current, new Map([[conflicts[0].key, 'draft']]))
  assert.deepEqual(result, { data: cards([card('one', 'My title', 'Current body')]), conflicts: [] })
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseBerryMark } from '../src/parser.js'

const fixture = readFileSync(new URL('../examples/compiler-all-blocks.berry.md', import.meta.url), 'utf8')

test('missing block fields carry precise additive Studio targets and useful source lines', () => {
  const source = fixture.replace('Text: Preserve **literal marker characters** as plain statement text.\n', '')
  const result = parseBerryMark(source)
  const diagnostic = result.diagnostics.find(item => item.code === 'BM_FIELD_REQUIRED' && item.studioTarget?.blockId === 'compiler-statement')
  assert.ok(diagnostic)
  assert.equal(diagnostic.line, 72)
  assert.deepEqual(diagnostic.studioTarget, { blockId: 'compiler-statement', kind: 'CB3', field: 'Text' })
})

test('missing nested and comparison-section fields identify their parent, nested ID, section, and field', () => {
  const source = fixture
    .replace('Title: BM-TEST step one\n', '')
    .replace('Title: BM-TEST left\n', '')
  const result = parseBerryMark(source)
  const step = result.diagnostics.find(item => item.code === 'BM_FIELD_REQUIRED' && item.studioTarget?.nestedId === 'compiler-step-one')
  assert.ok(step)
  assert.deepEqual(step.studioTarget, {
    blockId: 'compiler-sequence', nestedId: 'compiler-step-one', kind: 'STEP', field: 'Title'
  })
  const left = result.diagnostics.find(item => item.code === 'BM_HEADER_TITLE' && item.studioTarget?.section === 'left')
  assert.ok(left)
  assert.deepEqual(left.studioTarget, {
    blockId: 'compiler-comparison', section: 'left', kind: 'LEFT', field: 'Title'
  })
})

test('Scripture consistency keeps the compiler target string while adding structured Studio navigation', () => {
  const source = fixture
    .replace('Text Status: referenceOnly\nUsage Rights Confirmed: false\nPractice Status: notConfigured\n[[/CB2]]', 'Text Status: provided\nUsage Rights Confirmed: false\nPractice Status: notConfigured\n[[/CB2]]')
  const result = parseBerryMark(source)
  const diagnostics = result.diagnostics.filter(item => item.studioTarget?.blockId === 'compiler-scripture' && item.target === 'compiler-scripture')
  assert.ok(diagnostics.length > 0)
  for (const diagnostic of diagnostics) {
    assert.equal(diagnostic.studioTarget.kind, 'CB2')
    assert.equal(diagnostic.studioTarget.blockId, 'compiler-scripture')
  }
})

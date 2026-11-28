import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createStudioServer, listenStudio } from '../src/studio/application/server.js'

const fixture = readFileSync(new URL('../examples/compiler-all-blocks.berry.md', import.meta.url), 'utf8')

async function harness(run) {
  const server = createStudioServer()
  const { port } = await listenStudio(server, { port: 0 })
  const origin = `http://127.0.0.1:${port}`
  const request = async (path, { method = 'GET', body } = {}) => {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        'X-BerryMark-Studio': '1',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { status: response.status, body: await response.json() }
  }
  try {
    await run({ request })
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

async function openDocument(request, source = fixture) {
  const response = await request('/api/documents', {
    method: 'POST',
    body: { action: 'open', filename: 'fixture.berry.md', source }
  })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  return response.body
}

async function operation(request, document, name, payload) {
  return request(`/api/documents/${document.id}/operations`, {
    method: 'POST',
    body: { revision: document.revision, operation: name, payload }
  })
}

async function apply(request, document, name, payload) {
  const response = await operation(request, document, name, payload)
  assert.equal(response.status, 200, JSON.stringify(response.body))
  assert.equal(response.body.revision, document.revision + 1)
  return response.body
}

async function serialize(request, document) {
  const response = await request(`/api/documents/${document.id}/serialize`, {
    method: 'POST', body: { revision: document.revision }
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body
}

test('all block and nested operation families preserve stable IDs and return deterministic creation IDs', async () => {
  await harness(async ({ request }) => {
    let document = await openDocument(request)
    document = await apply(request, document, 'block.add', {
      screenId: 'compiler-fixture-screen',
      index: 0,
      spec: { type: 'CB1', idHint: 'Draft teaching', body: 'Initial teaching.' }
    })
    const blockId = document.result
    assert.equal(blockId, 'draft-teaching')
    assert.equal(document.screens[0].blocks[0].id, blockId)

    document = await apply(request, document, 'block.update', { id: blockId, changes: { body: 'Updated **teaching**.' } })
    assert.equal(document.screens[0].blocks.find(block => block.id === blockId).text, 'Updated **teaching**.')
    document = await apply(request, document, 'block.move', {
      id: blockId, destinationScreenId: 'compiler-fixture-screen', index: 9
    })
    assert.equal(document.screens[0].blocks.at(-1).id, blockId)

    document = await apply(request, document, 'nested.add', {
      blockId: 'compiler-cards',
      spec: { type: 'CARD', idHint: 'Draft card', fields: { Title: 'Draft title', Body: 'Draft body.' } }
    })
    const nestedId = document.result
    assert.equal(nestedId, 'draft-card')
    document = await apply(request, document, 'nested.update', {
      blockId: 'compiler-cards', reference: nestedId, changes: { fields: { Title: 'Updated card' } }
    })
    const cards = document.screens[0].blocks.find(block => block.id === 'compiler-cards').cards
    assert.equal(cards.find(card => card.id === nestedId).fields.Title, 'Updated card')
    document = await apply(request, document, 'nested.move', { blockId: 'compiler-cards', reference: nestedId, index: 0 })
    assert.equal(document.screens[0].blocks.find(block => block.id === 'compiler-cards').cards[0].id, nestedId)
    document = await apply(request, document, 'nested.remove', { blockId: 'compiler-cards', reference: nestedId })
    assert.equal(document.screens[0].blocks.find(block => block.id === 'compiler-cards').cards.some(card => card.id === nestedId), false)
    document = await apply(request, document, 'block.remove', { id: blockId })
    assert.equal(document.screens[0].blocks.some(block => block.id === blockId), false)
  })
})

test('block duplication regenerates every semantic ID and clears Scripture rights without changing the original or metadata', async () => {
  await harness(async ({ request }) => {
    const original = await openDocument(request)
    const before = await serialize(request, original)
    const duplicated = await apply(request, original, 'block.duplicate', {
      id: 'compiler-study', expectedTargetDigest: original.targets['compiler-study']
    })
    const id = duplicated.result
    assert.equal(id, 'compiler-study-copy')
    const blocks = duplicated.screens[0].blocks
    const originalIndex = blocks.findIndex(block => block.id === 'compiler-study')
    assert.equal(blocks[originalIndex + 1].id, id)
    const source = blocks[originalIndex]
    const copy = blocks[originalIndex + 1]
    assert.deepEqual(source, original.screens[0].blocks.find(block => block.id === 'compiler-study'))
    assert.equal(copy.title, source.title)
    assert.equal(copy.body, source.body)
    assert.equal(copy.scriptures.length, 2)
    assert.deepEqual(copy.scriptures.map(item => item.id), [
      'compiler-study-reference-only-copy', 'compiler-study-provided-copy'
    ])
    assert.equal(new Set(blocks.flatMap(block => [block.id, ...(block.scriptures ?? []).map(item => item.id)])).size,
      blocks.reduce((count, block) => count + 1 + (block.scriptures?.length ?? 0), 0))
    assert.equal(copy.scriptures[1].fields.Passage, source.scriptures[1].fields.Passage)
    assert.equal(copy.scriptures[1].fields['Usage Rights Confirmed'], undefined)
    assert.equal(copy.scriptures[1].fields['Practice Status'], 'notConfigured')
    assert.equal(source.scriptures[1].fields['Usage Rights Confirmed'], 'true')
    assert.equal(source.scriptures[1].fields['Practice Status'], 'configured')
    assert.deepEqual(duplicated.metadata, original.metadata)

    const after = await serialize(request, duplicated)
    assert.equal(after.source.split('---')[1], before.source.split('---')[1])
    assert.match(after.source, /\[\[CB8 id=compiler-study-copy\]\]/)
    assert.equal((after.source.match(/Usage Rights Confirmed: true/g) ?? []).length, 1)
    assert.equal(after.source.includes('[[SCRIPTURE id=compiler-study-provided-copy]]\nReference: Synthetic 1:1\nTranslation: BM-TEST\nText Status: provided\nPassage: Rights-safe synthetic passage written only for this fixture.\nPractice Status: notConfigured'), true)

    const undone = await apply(request, duplicated, 'history.undo', {})
    assert.equal((await serialize(request, undone)).source, before.source)
    const redone = await apply(request, undone, 'history.redo', {})
    assert.equal((await serialize(request, redone)).source, after.source)
  })
})

test('group rollback is exact for failures in the first, middle, and last positions', async () => {
  await harness(async ({ request }) => {
    const original = await openDocument(request)
    const before = await serialize(request, original)
    for (const failureIndex of [0, 1, 2]) {
      const operations = [0, 1, 2].map(index => index === failureIndex
        ? { operation: 'screen.update', payload: { id: 'compiler-fixture-screen', label: 42 } }
        : { operation: 'metadata.set', payload: { path: 'challenge.title', value: `Grouped ${failureIndex}-${index}` } })
      const response = await request(`/api/documents/${original.id}/operations`, {
        method: 'POST', body: { revision: original.revision, operations }
      })
      assert.equal(response.status, 422, JSON.stringify(response.body))
      assert.deepEqual((await request(`/api/documents/${original.id}`)).body, original)
      assert.deepEqual(await serialize(request, original), before)
    }
  })
})

test('group target preconditions use pre-transaction state and stale targets cannot partially apply', async () => {
  await harness(async ({ request }) => {
    const original = await openDocument(request)
    const expectedTargetDigest = original.targets['compiler-statement']
    const operations = [
      { operation: 'block.update', payload: { id: 'compiler-statement', expectedTargetDigest, changes: { fields: { Label: 'First grouped change' } } } },
      { operation: 'block.update', payload: { id: 'compiler-statement', expectedTargetDigest, changes: { fields: { Text: 'Second grouped change' } } } }
    ]
    const applied = await request(`/api/documents/${original.id}/operations`, {
      method: 'POST', body: { revision: original.revision, operations }
    })
    assert.equal(applied.status, 200, JSON.stringify(applied.body))
    assert.equal(applied.body.revision, 1)
    const statement = applied.body.screens[0].blocks.find(block => block.id === 'compiler-statement')
    assert.equal(statement.fields.Label, 'First grouped change')
    assert.equal(statement.fields.Text, 'Second grouped change')

    const stale = await request(`/api/documents/${original.id}/operations`, {
      method: 'POST',
      body: {
        revision: applied.body.revision,
        operations: [
          { operation: 'metadata.set', payload: { path: 'challenge.title', value: 'Must not apply' } },
          { operation: 'block.update', payload: { id: 'compiler-statement', expectedTargetDigest, changes: { fields: { Label: 'Must not apply' } } } }
        ]
      }
    })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.error.code, 'BM_STUDIO_TARGET_CONFLICT')
    const { results, ...appliedSnapshot } = applied.body
    assert.deepEqual((await request(`/api/documents/${original.id}`)).body, appliedSnapshot)
  })
})

test('undo and redo restore exact source and review state with monotonic revisions and redo invalidation', async () => {
  await harness(async ({ request }) => {
    const approved = fixture
      .replace('approvalStatus: pending', 'approvalStatus: approved')
      .replace('approvedBy: null', 'approvedBy: Synthetic QA reviewer')
      .replace('approvedAt: null', 'approvedAt: "2026-11-20T12:00:00Z"')
    const original = await openDocument(request, approved)
    const before = await serialize(request, original)
    const changed = await apply(request, original, 'metadata.set', { path: 'challenge.title', value: 'History title' })
    const after = await serialize(request, changed)
    assert.equal(JSON.parse(after.reviewState).approvalStale, true)
    assert.notEqual(after.source, before.source)

    const undone = await apply(request, changed, 'history.undo', {})
    assert.equal(undone.revision, 2)
    assert.equal(undone.canRedo, true)
    assert.equal((await serialize(request, undone)).source, before.source)
    assert.equal((await serialize(request, undone)).reviewState, before.reviewState)

    const redone = await apply(request, undone, 'history.redo', {})
    assert.equal(redone.revision, 3)
    assert.equal((await serialize(request, redone)).source, after.source)
    assert.equal((await serialize(request, redone)).reviewState, after.reviewState)

    const undoneAgain = await apply(request, redone, 'history.undo', {})
    const diverged = await apply(request, undoneAgain, 'metadata.set', { path: 'challenge.title', value: 'Diverged title' })
    assert.equal(diverged.revision, 5)
    assert.equal(diverged.canRedo, false)
    const emptyRedo = await operation(request, diverged, 'history.redo', {})
    assert.equal(emptyRedo.status, 409)
    assert.equal(emptyRedo.body.error.code, 'BM_STUDIO_HISTORY_EMPTY')

    const noOp = await operation(request, diverged, 'metadata.set', { path: 'challenge.title', value: 'Diverged title' })
    assert.equal(noOp.status, 200)
    assert.equal(noOp.body.revision, diverged.revision)
  })
})

test('compilation preflight is revision-bound, source-bound, read-only, and explicit about invalid input', async () => {
  await harness(async ({ request }) => {
    const document = await openDocument(request)
    const path = `/api/documents/${document.id}/compile`
    const compiled = await request(path, { method: 'POST', body: { revision: document.revision } })
    assert.equal(compiled.status, 200, JSON.stringify(compiled.body))
    assert.equal(compiled.body.ok, true)
    assert.equal(compiled.body.revision, document.revision)
    assert.equal(compiled.body.sourceSha256, document.sourceSha256)
    assert.equal(compiled.body.reviewReport.source.sha256, document.sourceSha256)
    assert.equal(compiled.body.reviewReport.publicationReady, false)
    assert.deepEqual((await request(`/api/documents/${document.id}`)).body, document)
    const conflict = await request(path, { method: 'POST', body: { revision: -1 } })
    assert.equal(conflict.status, 409)

    const created = await request('/api/documents', { method: 'POST', body: { action: 'new', filename: 'empty.berry.md' } })
    const incomplete = await request(`/api/documents/${created.body.id}/compile`, {
      method: 'POST', body: { revision: created.body.revision }
    })
    assert.equal(incomplete.status, 200)
    assert.equal(incomplete.body.ok, false)
    assert.equal(incomplete.body.diagnostics[0].code, 'BM_COMPILER_INVALID_INPUT')
  })
})

test('rich-text application is server-serialized, digest-bound, no-op aware, and read-only for unsupported source', async () => {
  await harness(async ({ request }) => {
    let document = await openDocument(request)
    document = await apply(request, document, 'block.add', {
      screenId: 'compiler-fixture-screen', spec: { type: 'CB1', idHint: 'Rich draft', body: 'Initial paragraph.' }
    })
    const id = document.result
    const model = { blocks: [{ type: 'paragraph', inlines: [{ text: 'Graphical ' }, { text: 'edit', bold: true }] }] }
    const edited = await apply(request, document, 'richText.update', {
      id, expectedTargetDigest: document.targets[id], model
    })
    assert.equal(edited.screens[0].blocks.find(block => block.id === id).text, 'Graphical **edit**')
    const noOp = await operation(request, edited, 'richText.update', {
      id, expectedTargetDigest: edited.targets[id], model
    })
    assert.equal(noOp.status, 200)
    assert.equal(noOp.body.revision, edited.revision)
    const invalid = await operation(request, edited, 'richText.update', {
      id, expectedTargetDigest: edited.targets[id], model: { blocks: [{ type: 'list', inlines: [] }] }
    })
    assert.equal(invalid.status, 422)
    assert.equal(invalid.body.error.code, 'BM_STUDIO_RICH_TEXT_INVALID')

    const withUnsupported = await apply(request, edited, 'block.add', {
      screenId: 'compiler-fixture-screen',
      spec: { type: 'CB1', idHint: 'Unsupported rich draft', body: '```\ncode fence\n```' }
    })
    const unsupportedId = withUnsupported.result
    assert.equal(withUnsupported.richText[`${unsupportedId}:body`].editable, false)
    const unsupported = await operation(request, withUnsupported, 'richText.update', {
      id: unsupportedId, expectedTargetDigest: withUnsupported.targets[unsupportedId], model
    })
    assert.equal(unsupported.status, 409)
    assert.equal(unsupported.body.error.code, 'BM_STUDIO_RICH_REGION_UNSUPPORTED')
  })
})

test('rich-header repair inserts only required separators and is an exact no-op once repaired', async () => {
  await harness(async ({ request }) => {
    const source = fixture
      .replace('Title: BM-TEST optional study\n\nStudy body', 'Title: BM-TEST optional study\nStudy body')
      .replace('Title: BM-TEST left\n\nLeft body', 'Title: BM-TEST left\nLeft body')
    let document = await openDocument(request, source)
    assert.equal(document.status, 'incomplete')
    document = await apply(request, document, 'richText.repairHeader', { id: 'compiler-study' })
    document = await apply(request, document, 'richText.repairHeader', { id: 'compiler-comparison', section: 'left' })
    assert.equal((await serialize(request, document)).source, fixture)
    const noOp = await operation(request, document, 'richText.repairHeader', { id: 'compiler-study' })
    assert.equal(noOp.status, 200)
    assert.equal(noOp.body.revision, document.revision)
  })
})

test('unrepresentable rich edits leave the revision, review state, source and history unchanged', async () => {
  await harness(async ({ request }) => {
    const opened = await openDocument(request)
    const path = `/api/documents/${opened.id}/operations`
    const before = await serialize(request, opened)
    const id = 'compiler-comparison'
    const expectedTargetDigest = opened.targets[id]
    const richEdit = {
      operation: 'richText.update',
      payload: { id, section: 'left', expectedTargetDigest,
        model: { blocks: [{ type: 'paragraph', inlines: [{ text: '    Indented prose' }] }] } }
    }
    const precedingEdit = {
      operation: 'block.update',
      payload: { id, expectedTargetDigest, changes: { left: { title: 'Must roll back' } } }
    }
    for (const edit of [richEdit, { operations: [precedingEdit, richEdit] }]) {
      const rejected = await request(path, { method: 'POST', body: { revision: opened.revision, ...edit } })
      assert.equal(rejected.status, 422)
      assert.equal(rejected.body.error.code, 'BM_STUDIO_RICH_TEXT_INVALID')
      assert.deepEqual(await serialize(request, opened), before)
      const fetched = await request(`/api/documents/${opened.id}`)
      assert.equal(fetched.status, 200)
      assert.equal(fetched.body.canUndo, false)
      assert.equal(fetched.body.canRedo, false)
    }
  })
})

test('a standalone rich update rolls back if the manuscript would reinterpret the body as a title', async () => {
  await harness(async ({ request }) => {
    const source = fixture.replace('Title: BM-TEST optional study\n', '')
    const opened = await openDocument(request, source)
    const before = await serialize(request, opened)
    const id = 'compiler-study'
    assert.equal(opened.richText[`${id}:body`].editable, true)
    const rejected = await operation(request, opened, 'richText.update', {
      id, expectedTargetDigest: opened.targets[id],
      model: {
        blocks: [
          { type: 'paragraph', inlines: [{ text: 'Title: This is intended as body text' }] },
          { type: 'paragraph', inlines: [{ text: 'Second body paragraph' }] }
        ]
      }
    })
    assert.equal(rejected.status, 422)
    assert.equal(rejected.body.error.code, 'BM_STUDIO_RICH_TEXT_INVALID')
    assert.match(rejected.body.error.message, /cannot be represented in the manuscript/)
    assert.deepEqual(await serialize(request, opened), before)
    const fetched = await request(`/api/documents/${opened.id}`)
    assert.equal(fetched.body.canUndo, false)
  })
})

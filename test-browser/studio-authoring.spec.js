import { readFile } from 'node:fs/promises'
import { test as base, expect } from '@playwright/test'
import { installMemoryFileHarness } from './memory-file-harness.js'

const fixtureSource = await readFile(new URL('../examples/compiler-all-blocks.berry.md', import.meta.url), 'utf8')

const test = base.extend({
  page: async ({ page }, use) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      const expectedProtocolResponse = /^Failed to load resource: the server responded with a status of (409|422)/.test(message.text())
      if (message.type() === 'error' && !expectedProtocolResponse) errors.push(message.text())
    })
    await use(page)
    expect(errors).toEqual([])
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(installMemoryFileHarness)
  await page.goto('/')
})

async function createDocument(page) {
  await page.locator('#new-button').click()
  await page.locator('#new-title').fill('Graphical authoring draft')
  await page.locator('#new-form button[type="submit"]').click()
  await expect(page.locator('#document-name')).toHaveText('untitled.berry.md')
  await page.locator('#empty-add-screen').click()
  await page.locator('#screen-label-input').fill('Authoring')
  await page.locator('#screen-heading-input').fill('All graphical blocks')
  await page.locator('#screen-dialog-submit').click()
  await expect(page.locator('#screen-heading')).toHaveText('All graphical blocks')
}

async function openFixture(page) {
  await page.evaluate(source => {
    const files = globalThis.__berryMarkTestFiles
    files.set('working.berry.md', source)
    files.nextOpen(['working.berry.md'])
  }, fixtureSource)
  await page.locator('#open-button').click()
  await expect(page.locator('#document-name')).toHaveText('working.berry.md')
}

async function addBlock(page, type) {
  await page.locator('#add-block-button').click()
  await page.locator('#block-type').selectOption(type)
  await page.locator('#block-dialog-submit').click()
  const article = page.locator(`.block-editor[data-block-type="${type}"]`).last()
  await expect(article).toBeVisible()
  return article
}

async function applyBlock(page, article, expectedStatus = 200) {
  const response = page.waitForResponse(response => response.url().endsWith('/operations') && response.request().method() === 'POST')
  await article.locator('[data-editor-action="apply-block"]').click()
  expect((await response).status()).toBe(expectedStatus)
}

async function makeAuthored(scope, path) {
  await scope.locator(`[data-path-state="${path}"]`).selectOption('authored')
}

async function fillPath(scope, path, value) {
  await scope.locator(`[data-path="${path}"]`).fill(value)
}

async function saveAs(page, manuscriptName, reviewName) {
  await page.evaluate(({ manuscriptName, reviewName }) => {
    globalThis.__berryMarkTestFiles.nextSave(manuscriptName, reviewName)
  }, { manuscriptName, reviewName })
  await page.locator('#save-as-button').click()
  await page.locator('#choose-save-manuscript').click()
  await page.locator('#choose-save-review').click()
  await page.locator('#confirm-save-destinations').click()
  await expect(page.locator('#notice-text')).toContainText('Read-back verification passed')
}

test('constructs, populates, formats, reorders, removes nested items, and saves all nine block types graphically', async ({ page }) => {
  await createDocument(page)

  const cb1 = await addBlock(page, 'CB1')
  const teaching = cb1.locator('[data-rich-inline]')
  await teaching.fill('Graphical teaching text')
  await teaching.evaluate(node => {
    const range = document.createRange()
    range.setStart(node.firstChild, 0)
    range.setEnd(node.firstChild, 'Graphical'.length)
    const selection = globalThis.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await cb1.getByRole('button', { name: 'Bold in Teaching rich text block 1' }).click()
  await applyBlock(page, cb1)
  await expect(cb1).not.toHaveAttribute('data-draft', 'true')

  const cb2 = await addBlock(page, 'CB2')
  await fillPath(cb2, 'fields.Reference', 'John 11:35')
  await fillPath(cb2, 'fields.Translation', 'BM-TEST')
  await cb2.locator('[data-path="fields.Text Status"]').selectOption('referenceOnly')
  await cb2.locator('[data-path="fields.Usage Rights Confirmed"]').selectOption('false')
  await cb2.locator('[data-path="fields.Practice Status"]').selectOption('notConfigured')
  await applyBlock(page, cb2)

  const cb3 = await addBlock(page, 'CB3')
  await fillPath(cb3, 'fields.Text', 'A **literal** key statement')
  await makeAuthored(cb3, 'fields.Label')
  await fillPath(cb3, 'fields.Label', 'Remember')
  await applyBlock(page, cb3)

  const cb4 = await addBlock(page, 'CB4')
  await fillPath(cb4.locator('[data-section="left"]'), 'title', 'Left')
  await fillPath(cb4.locator('[data-section="right"]'), 'title', 'Right')
  await cb4.locator('[data-section="left"] [data-rich-inline]').fill('Left **source markers** are edited as text')
  await cb4.locator('[data-section="right"] [data-rich-inline]').fill('Right rich body')
  await makeAuthored(cb4, 'footer')
  await fillPath(cb4, 'footer', 'Literal comparison footer')
  await applyBlock(page, cb4)

  const cb5 = await addBlock(page, 'CB5')
  await fillPath(cb5.locator('.nested-editor-item').nth(0), 'fields.Title', 'First card')
  await cb5.getByRole('button', { name: 'Add card', exact: true }).click()
  await expect(cb5.locator('.nested-editor-item')).toHaveCount(2)
  await fillPath(cb5.locator('.nested-editor-item').nth(1), 'fields.Title', 'Second card')
  await cb5.getByRole('button', { name: 'Move Visual cards item 2 up' }).click()
  await applyBlock(page, cb5)
  await expect(cb5.locator('.nested-editor-item').nth(0).locator('[data-path="fields.Title"]')).toHaveValue('Second card')
  await cb5.getByRole('button', { name: 'Remove Visual cards item 1' }).click()
  await applyBlock(page, cb5)
  await expect(cb5.locator('.nested-editor-item')).toHaveCount(1)

  const cb6 = await addBlock(page, 'CB6')
  await cb6.locator('[data-path="fields.Cycle"]').selectOption('true')
  await makeAuthored(cb6, 'fields.Return Caption')
  await fillPath(cb6, 'fields.Return Caption', 'Return to the first step')
  for (const [index, title, body] of [[0, 'One', 'First step'], [1, 'Two', 'Second step']]) {
    const step = cb6.locator('.nested-editor-item').nth(index)
    await fillPath(step, 'fields.Title', title)
    await fillPath(step, 'fields.Body', body)
  }
  await makeAuthored(cb6, 'fields.Conclusion')
  await fillPath(cb6, 'fields.Conclusion', 'Sequence complete')
  await applyBlock(page, cb6)

  const cb7 = await addBlock(page, 'CB7')
  await fillPath(cb7, 'fields.Question', 'What will you practice?')
  await cb7.getByRole('button', { name: 'Add choice', exact: true }).click()
  await cb7.getByRole('button', { name: 'Add choice', exact: true }).click()
  for (const [index, label, prompt] of [[0, 'Reflect', 'Write a reflection'], [1, 'Pray', 'Offer a prayer']]) {
    const choice = cb7.locator('.nested-editor-item').nth(index)
    await fillPath(choice, 'fields.Label', label)
    await fillPath(choice, 'fields.Prompt', prompt)
  }
  await applyBlock(page, cb7)

  const cb8 = await addBlock(page, 'CB8')
  await fillPath(cb8, 'title', 'Optional study')
  await cb8.locator('[data-rich-region="body"] [data-rich-inline]').fill('Deeper study body')
  await cb8.getByRole('button', { name: 'Add scripture', exact: true }).click()
  const scripture = cb8.locator('.nested-editor-item')
  await fillPath(scripture, 'fields.Reference', 'John 11:35')
  await fillPath(scripture, 'fields.Translation', 'BM-TEST')
  await scripture.locator('[data-path="fields.Text Status"]').selectOption('referenceOnly')
  await scripture.locator('[data-path="fields.Usage Rights Confirmed"]').selectOption('false')
  await scripture.locator('[data-path="fields.Practice Status"]').selectOption('notConfigured')
  await applyBlock(page, cb8)

  const cb9 = await addBlock(page, 'CB9')
  await fillPath(cb9, 'text', 'First *literal* prayer paragraph.\n\nSecond prayer paragraph.')
  await applyBlock(page, cb9)

  await expect(page.locator('.block-editor')).toHaveCount(9)
  await saveAs(page, 'authored.berry.md', 'authored.berry.md.review.json')
  const source = await page.evaluate(() => globalThis.__berryMarkTestFiles.text('authored.berry.md'))
  for (const type of ['CB1', 'CB2', 'CB3', 'CB4', 'CB5', 'CB6', 'CB7', 'CB8', 'CB9']) {
    expect(source).toContain(`[[${type} id=`)
  }
  expect(source).toContain('**Graphical** teaching text')
  expect(source).toContain('A **literal** key statement')
  expect(source).toContain('First *literal* prayer paragraph.')
  expect(source).toContain('Title: First card')
  expect(source).not.toContain('Title: Second card')
  expect(source.indexOf('Label: Reflect')).toBeLessThan(source.indexOf('Label: Pray'))
})

test('compilation preflight is separate from validation and exact history preserves unapplied drafts and save cancellation', async ({ page }) => {
  await openFixture(page)
  await expect(page.locator('[data-block-id="compiler-rich-teaching"] .rich-readonly')).toBeVisible()
  await expect(page.locator('[data-block-id="compiler-rich-teaching"] [contenteditable="true"]')).toHaveCount(0)

  const statement = page.locator('[data-block-id="compiler-statement"]')
  await fillPath(statement, 'fields.Text', 'Graphical statement update')
  await applyBlock(page, statement)
  await page.locator('#preflight-button').click()
  await expect(page.locator('#preflight-status')).toContainText('Compilation succeeded')
  await expect(page.locator('#preflight-output')).toContainText('"publicationReady": false')

  const prayer = page.locator('[data-block-id="compiler-prayer"]')
  await fillPath(prayer, 'text', 'Unapplied prayer draft')
  await page.locator('#undo-button').click()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Unapplied prayer draft')
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Preserve **literal marker characters** as plain statement text.')
  await page.locator('#redo-button').click()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Unapplied prayer draft')
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Graphical statement update')

  page.once('dialog', dialog => dialog.dismiss())
  await page.locator('#save-as-button').click()
  await expect(page.locator('#save-dialog')).not.toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('#save-as-button').click()
  await expect(page.locator('#save-dialog')).toBeVisible()
  await page.locator('[data-close-dialog="save-dialog"]').click()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Unapplied prayer draft')
  expect(await page.evaluate(() => globalThis.__berryMarkTestFiles.text('working.berry.md'))).toBe(fixtureSource)
})

test('target conflicts retain block drafts, support explicit rebase, and rejected groups remain atomic', async ({ page }) => {
  await openFixture(page)
  const statement = page.locator('[data-block-id="compiler-statement"]')
  const input = statement.locator('[data-path="fields.Text"]')
  await input.fill('Preserved conflict draft')
  let conflict = true
  await page.route('**/api/documents/*/operations', async route => {
    const body = route.request().postDataJSON()
    if (conflict && body.operations) body.operations[0].payload.expectedTargetDigest = '0'.repeat(64)
    await route.continue({ postData: JSON.stringify(body) })
  })
  await applyBlock(page, statement, 409)
  await expect(input).toHaveValue('Preserved conflict draft')
  await expect(statement.locator('[data-editor-action="rebase-draft"]')).toBeVisible()
  conflict = false
  await statement.locator('[data-editor-action="rebase-draft"]').click()
  await page.unroute('**/api/documents/*/operations')
  await applyBlock(page, statement)
  await expect(input).toHaveValue('Preserved conflict draft')

  await input.fill('Draft after rejected group')
  await page.route('**/api/documents/*/operations', async route => {
    const body = route.request().postDataJSON()
    body.operations[0].payload.changes = null
    await route.continue({ postData: JSON.stringify(body) })
  })
  await applyBlock(page, statement, 422)
  await expect(input).toHaveValue('Draft after rejected group')
  await expect(page.locator('#notice-text')).toContainText('No Content Block changes were applied. Your draft is preserved.')
})

test('diagnostic links focus their target and block remove/cross-screen move preserve stable identity', async ({ page }) => {
  await createDocument(page)
  const scripture = await addBlock(page, 'CB2')
  const id = await scripture.getAttribute('data-block-id')
  const diagnosticButton = page.locator('#diagnostic-list .diagnostic-target').first()
  await expect(diagnosticButton).toBeVisible()
  await diagnosticButton.click()
  await expect(scripture.locator('[data-path="fields.Reference"]')).toBeFocused()

  await page.locator('#add-screen-button').click()
  await page.locator('#screen-label-input').fill('Destination')
  await page.locator('#screen-dialog-submit').click()
  await page.getByRole('button', { name: 'Select Authoring', exact: true }).click()
  await scripture.locator('[data-block-action="move-to-screen"]').selectOption({ label: 'Move to · Destination' })
  await expect(page.locator('#screen-heading')).toHaveText('Destination')
  await expect(page.locator(`[data-block-id="${id}"]`)).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.locator(`[data-block-id="${id}"] [data-editor-action="block-remove"]`).click()
  await expect(page.locator(`[data-block-id="${id}"]`)).toHaveCount(0)
})

test('rebasing after Undo applies only the locally edited statement field', async ({ page }) => {
  await openFixture(page)
  const statement = page.locator('[data-block-id="compiler-statement"]')
  await fillPath(statement, 'fields.Label', 'Label to undo')
  await applyBlock(page, statement)
  await fillPath(statement, 'fields.Text', 'Text-only draft')
  await page.locator('#undo-button').click()
  await applyBlock(page, statement, 409)
  await statement.getByRole('button', { name: 'Rebase draft to current block' }).click()
  await expect(statement.locator('[data-path="fields.Label"]')).toHaveValue('BM-TEST statement')
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Text-only draft')
  await applyBlock(page, statement)
  await expect(statement.locator('[data-path="fields.Label"]')).toHaveValue('BM-TEST statement')
})

test('nested rebase uses stable IDs and requires a decision on an overlapping field', async ({ page }) => {
  await openFixture(page)
  const cards = page.locator('[data-block-id="compiler-cards"]')
  const card = cards.locator('[data-nested-key="compiler-card-full"]')
  const title = card.locator('[data-path="fields.Title"]')
  const original = await title.inputValue()
  await title.fill('Applied title to undo')
  await applyBlock(page, cards)
  await title.fill('My draft title')
  await card.locator('[data-path="fields.Body"]').fill('My draft body')
  await page.locator('#undo-button').click()
  await applyBlock(page, cards, 409)
  await cards.getByRole('button', { name: 'Rebase draft to current block' }).click()
  const conflict = cards.getByRole('group', { name: 'cards · compiler-card-full · Title' })
  await expect(conflict).toContainText(original)
  await expect(conflict).toContainText('My draft title')
  await expect(cards.getByRole('button', { name: 'Apply block changes' })).toBeDisabled()
  await conflict.getByRole('button', { name: 'Use current value' }).click()
  await expect(title).toHaveValue(original)
  await expect(card.locator('[data-path="fields.Body"]')).toHaveValue('My draft body')
  await applyBlock(page, cards)
  await expect(title).toHaveValue(original)
})

test('rejects an unrepresentable graphical paragraph and preserves its draft', async ({ page }) => {
  await openFixture(page)
  const comparison = page.locator('[data-block-id="compiler-comparison"]')
  const left = comparison.locator('[data-section="left"]')
  const title = left.locator('[data-path="title"]')
  const originalTitle = await title.inputValue()
  const inline = left.locator('[data-rich-inline]')
  await title.fill('Title in a rejected group')
  await inline.fill('    Indented paragraph')
  const rejected = page.waitForResponse(response => response.url().endsWith('/operations') && response.request().method() === 'POST')
  await comparison.getByRole('button', { name: 'Apply block changes' }).click()
  const result = await rejected
  expect(result.status()).toBe(422)
  expect((await result.json()).error.code).toBe('BM_STUDIO_RICH_TEXT_INVALID')
  await expect(comparison).toHaveAttribute('data-draft', 'true')
  await expect(inline).toHaveJSProperty('textContent', '    Indented paragraph')
  await expect(title).toHaveValue('Title in a rejected group')
  await comparison.getByRole('button', { name: 'Reset unapplied edits' }).click()
  await expect(title).toHaveValue(originalTitle)
  await expect(inline).toHaveText('Left body with strong formatting.')
})

test('a graphical link wraps ordinary, bold, italic and whitespace in one span after Apply', async ({ page }) => {
  await createDocument(page)
  const block = await addBlock(page, 'CB1')
  const inline = block.locator('[data-rich-inline]')
  await inline.fill('Ordinary bold and italic words')
  const select = (start, end) => inline.evaluate((node, [start, end]) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let offset = 0
    let foundStart = false
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const next = offset + text.length
      if (!foundStart && start < next) {
        range.setStart(text, start - offset)
        foundStart = true
      }
      if (foundStart && end <= next) {
        range.setEnd(text, end - offset)
        break
      }
      offset = next
    }
    globalThis.getSelection().removeAllRanges()
    globalThis.getSelection().addRange(range)
  }, [start, end])
  await select(9, 13)
  await block.getByRole('button', { name: 'Bold in Teaching rich text block 1' }).click()
  await select(18, 24)
  await block.getByRole('button', { name: 'Italic in Teaching rich text block 1' }).click()
  await select(0, 24)
  page.once('dialog', dialog => dialog.accept('https://example.com/authoring'))
  await block.getByRole('button', { name: 'Link in Teaching rich text block 1' }).click()
  await applyBlock(page, block)
  const hyperlink = inline.locator('a')
  await expect(hyperlink).toHaveCount(1)
  await expect(hyperlink).toHaveText('Ordinary bold and italic')
  await expect(hyperlink.locator('strong')).toHaveText('bold')
  await expect(hyperlink.locator('em')).toHaveText('italic')
  await expect(inline).toHaveText('Ordinary bold and italic words')
})

test('rebase does not treat an untouched Boolean select as an authored edit', async ({ page }) => {
  await openFixture(page)
  const scripture = page.locator('[data-block-id="compiler-scripture"]')
  const rights = scripture.locator('[data-path="fields.Usage Rights Confirmed"]')
  await rights.selectOption('true')
  await applyBlock(page, scripture)
  await fillPath(scripture, 'fields.Reference', 'John 1:1')
  await page.locator('#undo-button').click()
  await applyBlock(page, scripture, 409)
  await scripture.getByRole('button', { name: 'Rebase draft to current block' }).click()
  await expect(rights).toHaveValue('false')
  await expect(scripture.locator('.draft-conflict')).toHaveCount(0)
  await applyBlock(page, scripture)
  await expect(rights).toHaveValue('false')
  await expect(scripture.locator('[data-path="fields.Reference"]')).toHaveValue('John 1:1')
})

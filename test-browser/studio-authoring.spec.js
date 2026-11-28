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

async function openFixture(page, source = fixtureSource) {
  await page.evaluate(source => {
    const files = globalThis.__berryMarkTestFiles
    files.set('working.berry.md', source)
    files.nextOpen(['working.berry.md'])
  }, source)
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

async function selectInlineText(scope, text) {
  await scope.evaluate((node, wanted) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let current
    while ((current = walker.nextNode())) {
      const start = current.data.indexOf(wanted)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(current, start)
      range.setEnd(current, start + wanted.length)
      const selection = globalThis.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      node.focus()
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
    throw new Error(`Text not found: ${wanted}`)
  }, text)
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

test('restores focus and caret in the second teaching block and repeated fields', async ({ page }) => {
  const originalTeaching = '[[CB1 id=focus-second-teaching]]\nSecond start / second end\n[[/CB1]]'
  const source = fixtureSource.replace('[[CB2 id=compiler-scripture]]', `${originalTeaching}\n\n[[CB2 id=compiler-scripture]]`)
  await openFixture(page, source)
  const teachings = page.locator('.block-editor[data-block-type="CB1"]')
  await expect(teachings).toHaveCount(2)
  const second = teachings.nth(1)
  const paragraphs = second.locator('[data-rich-inline]')
  await selectInlineText(paragraphs.first(), ' / ')
  await page.keyboard.press('Enter')
  await expect(paragraphs).toHaveCount(2)
  await expect(paragraphs.nth(1)).toBeFocused()
  await page.keyboard.insertText('Continued: ')
  await expect(paragraphs.nth(1)).toHaveText('Continued: second end')
  const paragraphType = second.locator('[data-rich-block-type]').nth(1)
  await paragraphType.selectOption('blockquote')
  await expect(second.locator('.rich-quote')).toBeFocused()
  await paragraphType.selectOption('paragraph')
  await expect(paragraphs.nth(1)).toBeFocused()

  await second.getByRole('button', { name: 'Add bulleted list' }).click()
  const listItems = second.locator('[data-list-item-index]')
  await expect(listItems.first()).toBeFocused()
  await page.keyboard.insertText('First / follow-up')
  await selectInlineText(listItems.first(), ' / ')
  await page.keyboard.press('Enter')
  await expect(listItems.nth(1)).toBeFocused()
  await page.keyboard.insertText('Second ')
  await expect(listItems.nth(1)).toHaveText('Second follow-up')
  await second.getByRole('button', { name: 'Add paragraph' }).click()
  await second.getByRole('button', { name: 'Remove Teaching rich text block 4' }).click()
  await expect(listItems.first()).toBeFocused()

  // Trigger the same busy rerender as the preflight button while leaving the editor focused.
  const preflight = page.locator('#preflight-button')
  await selectInlineText(paragraphs.nth(1), 'Continued:')
  await page.keyboard.press('ArrowRight')
  await preflight.evaluate(node => node.click())
  await expect(paragraphs.nth(1)).toBeFocused()
  expect(await paragraphs.nth(1).evaluate(() => globalThis.getSelection().focusOffset)).toBe('Continued:'.length)

  const translation = page.locator('[data-nested-id="compiler-study-provided"] [data-path="fields.Translation"]')
  await translation.evaluate(node => {
    node.focus()
    node.setSelectionRange(2, 2)
  })
  await preflight.evaluate(node => node.click())
  await expect(page.locator('#preflight-status')).toContainText('Compilation succeeded')
  await expect(translation).toBeFocused()
  expect(await translation.evaluate(node => node.selectionStart)).toBe(2)
  await expect(second).toHaveAttribute('data-draft', 'true')
  await expect(page.locator('#screen-heading')).toHaveText('BM-TEST all Content Blocks')

  await applyBlock(page, second)
  await expect(second).not.toHaveAttribute('data-draft', 'true')
  await saveAs(page, 'focus.berry.md', 'focus.berry.md.review.json')
  const saved = await page.evaluate(() => globalThis.__berryMarkTestFiles.text('focus.berry.md'))
  expect(saved).toBe(source.replace(originalTeaching, [
    '[[CB1 id=focus-second-teaching]]',
    'Second start',
    '',
    'Continued: second end',
    '',
    '- First',
    '- Second follow-up',
    '[[/CB1]]'
  ].join('\n')))
})

test('compilation preflight is separate from validation and exact history preserves unapplied drafts and save cancellation', async ({ page }) => {
  await openFixture(page)
  await expect(page.locator('[data-block-id="compiler-rich-teaching"] .rich-readonly')).toHaveCount(0)
  await expect(page.locator('[data-block-id="compiler-rich-teaching"] [data-rich-list]')).toHaveCount(2)
  await expect(page.locator('[data-block-id="compiler-rich-teaching"] [contenteditable="true"]').first()).toBeVisible()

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


test('sustained rich authoring supports shortcuts, links, structural Enter, safe paste, and exact saved output', async ({ page }) => {
  await createDocument(page)
  const teaching = await addBlock(page, 'CB1')
  const first = teaching.locator('[data-rich-inline]').first()
  await first.fill('Grace trains steady practice')
  await selectInlineText(first, 'Grace')
  await first.press('Control+b')
  await expect(first.locator('strong,b')).toHaveText('Grace')
  await selectInlineText(first, 'trains')
  await first.press('Control+k')
  await expect(page.locator('#link-dialog')).toBeVisible()
  await page.locator('#link-url').fill('https://example.com/formation')
  await page.locator('#apply-link-button').click()
  await expect(first.locator('a')).toHaveAttribute('href', 'https://example.com/formation')

  await first.locator('a').evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    range.collapse(false)
    const selection = globalThis.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await first.press('Control+k')
  await page.locator('#link-url').fill('https://example.com/updated')
  await page.locator('#apply-link-button').click()
  await expect(first.locator('a')).toHaveAttribute('href', 'https://example.com/updated')

  await first.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    range.collapse(false)
    const selection = globalThis.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await first.press('Enter')
  await expect(teaching.locator('.rich-block')).toHaveCount(2)
  const second = teaching.locator('[data-rich-inline]').nth(1)
  await expect(second).toBeFocused()
  await second.fill('Second paragraph')
  await teaching.locator('[data-rich-block-type]').nth(1).selectOption('blockquote')
  await expect(teaching.locator('.rich-quote')).toHaveText('Second paragraph')

  await teaching.locator('[data-rich-block-type]').first().selectOption('bulleted-list')
  const firstItem = teaching.locator('[data-list-item-index="0"]')
  await expect(firstItem.locator('strong,b')).toHaveText('Grace')
  await expect(firstItem.locator('a')).toHaveAttribute('href', 'https://example.com/updated')
  await firstItem.evaluate(node => {
    const range = document.createRange()
    range.selectNodeContents(node)
    range.collapse(false)
    const selection = globalThis.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await firstItem.press('Enter')
  await expect(teaching.locator('[data-list-item-index]')).toHaveCount(2)
  const secondItem = teaching.locator('[data-list-item-index="1"]')
  await expect(secondItem).toBeFocused()
  await secondItem.fill('Remain attentive')

  const quote = teaching.locator('.rich-quote')
  await quote.fill('')
  await quote.focus()
  await quote.evaluate(node => {
    const transfer = new DataTransfer()
    transfer.setData('text/plain', 'Faithful <strong>plain text</strong>\r\nwith a new line')
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect(quote).toContainText('Faithful <strong>plain text</strong>')
  await expect(quote.locator('strong')).toHaveCount(0)

  await applyBlock(page, teaching)
  await expect(teaching).not.toHaveAttribute('data-draft', 'true')
  await saveAs(page, 'rich-authoring.berry.md', 'rich-authoring.berry.md.review.json')
  const source = await page.evaluate(() => globalThis.__berryMarkTestFiles.text('rich-authoring.berry.md'))
  expect(source).toContain('- **Grace** [trains](https://example.com/updated) steady practice')
  expect(source).toContain('- Remain attentive')
  expect(source).toContain('> Faithful \\<strong\\>plain text\\</strong\\>  \n> with a new line')
})


test('indexed insertion and applied-block duplication preserve drafts, regenerate identities, and clear Scripture rights', async ({ page }) => {
  test.setTimeout(60_000)
  await openFixture(page)
  const statement = page.locator('[data-block-id="compiler-statement"]')
  await fillPath(statement, 'fields.Text', 'Unapplied statement remains only on the original')
  await statement.getByRole('button', { name: 'Duplicate applied Key Statement compiler-statement' }).click()
  await expect(page.locator('.block-editor')).toHaveCount(10)
  await expect(page.locator('#notice-text')).toContainText('unapplied draft was preserved and not copied')
  const statementCopy = page.locator('[data-block-id="compiler-statement-copy"]')
  await expect(statementCopy).toBeVisible()
  await expect(statementCopy.locator('[data-path="fields.Text"]')).toHaveValue('Preserve **literal marker characters** as plain statement text.')
  await fillPath(statementCopy, 'fields.Text', 'This draft is local and not applied')
  await expect(statementCopy.locator('[data-path="fields.Text"]')).toHaveValue('This draft is local and not applied')
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Unapplied statement remains only on the original')

  await statement.getByRole('button', { name: 'Add a Content Block before Key Statement compiler-statement' }).click()
  await expect(page.locator('#block-dialog-title')).toHaveText('Add before Key Statement')
  await expect(page.locator('#block-position-note')).toContainText('before compiler-statement')
  await page.locator('#block-type').selectOption('CB9')
  await page.locator('#block-dialog-submit').click()
  const idsAfterBefore = await page.locator('.block-editor').evaluateAll(nodes => nodes.map(node => node.dataset.blockId))
  const statementIndex = idsAfterBefore.indexOf('compiler-statement')
  const beforeId = idsAfterBefore[statementIndex - 1]
  await expect(page.locator(`[data-block-id="${beforeId}"]`)).toHaveAttribute('data-block-type', 'CB9')
  await expect(page.locator(`[data-block-id="${beforeId}"]`)).toBeFocused()

  await statement.locator('[data-path="fields.Text"]').focus()
  await statement.locator('[data-path="fields.Text"]').press('Control+Alt+a')
  await expect(page.locator('#block-dialog-title')).toHaveText('Add after Key Statement')
  await expect(page.locator('#block-type')).toHaveValue('CB9')
  await page.locator('#block-type').selectOption('CB1')
  await page.locator('#block-dialog-submit').click()
  const idsAfterAfter = await page.locator('.block-editor').evaluateAll(nodes => nodes.map(node => node.dataset.blockId))
  const afterId = idsAfterAfter[idsAfterAfter.indexOf('compiler-statement') + 1]
  await expect(page.locator(`[data-block-id="${afterId}"]`)).toHaveAttribute('data-block-type', 'CB1')
  await expect(page.locator(`[data-block-id="${afterId}"]`)).toBeFocused()
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Unapplied statement remains only on the original')

  const study = page.locator('[data-block-id="compiler-study"]')
  await study.getByRole('button', { name: 'Duplicate applied Deeper Study compiler-study' }).click()
  const studyCopy = page.locator('[data-block-id="compiler-study-copy"]')
  await expect(studyCopy).toBeVisible()
  await expect(studyCopy.locator('.nested-editor-item')).toHaveCount(2)
  const originalProvided = study.locator('[data-nested-id="compiler-study-provided"]')
  const copiedProvided = studyCopy.locator('[data-nested-id="compiler-study-provided-copy"]')
  await expect(copiedProvided).toBeVisible()
  await expect(copiedProvided.locator('[data-path="fields.Passage"]')).toHaveValue('Rights-safe synthetic passage written only for this fixture.')
  await expect(copiedProvided.locator('[data-path="fields.Usage Rights Confirmed"]')).toHaveValue('')
  await expect(copiedProvided.locator('[data-path="fields.Practice Status"]')).toHaveValue('notConfigured')
  await expect(originalProvided.locator('[data-path="fields.Usage Rights Confirmed"]')).toHaveValue('true')
  await expect(originalProvided.locator('[data-path="fields.Practice Status"]')).toHaveValue('configured')
  await expect(page.locator('#notice-text')).toContainText('rights confirmations were cleared')

  page.once('dialog', dialog => dialog.accept())
  await saveAs(page, 'structural-authoring.berry.md', 'structural-authoring.berry.md.review.json')
  const source = await page.evaluate(() => globalThis.__berryMarkTestFiles.text('structural-authoring.berry.md'))
  expect(source).toContain('[[CB8 id=compiler-study-copy]]')
  expect(source).toContain('[[SCRIPTURE id=compiler-study-reference-only-copy]]')
  expect(source).toContain('[[SCRIPTURE id=compiler-study-provided-copy]]')
  expect(source.match(/Usage Rights Confirmed: true/g)).toHaveLength(1)
  expect(source).toContain('releaseAt: "2026-11-04T12:00:00Z"')
  expect(source).toContain('approvalStatus: pending')
  expect(source).not.toContain('Unapplied statement remains only on the original')
  expect(source).not.toContain('This draft is local and not applied')
})

test('keyboard screen/block navigation and applied history preserve drafts, focus, and page scroll', async ({ page }) => {
  await openFixture(page)
  const prayer = page.locator('[data-block-id="compiler-prayer"]')
  await fillPath(prayer, 'text', 'Synthetic unapplied prayer draft')
  const statement = page.locator('[data-block-id="compiler-statement"]')
  const statementInput = statement.locator('[data-path="fields.Text"]')
  await statementInput.focus()
  await statementInput.press('Control+Alt+ArrowDown')
  await expect(page.locator('[data-block-id="compiler-comparison"]')).toBeFocused()
  await page.locator('[data-block-id="compiler-comparison"]').press('Control+Alt+ArrowUp')
  await expect(statement).toBeFocused()

  await fillPath(statement, 'fields.Text', 'Applied synthetic statement revision')
  await applyBlock(page, statement)
  await expect(statement).not.toHaveAttribute('data-draft', 'true')
  await statementInput.press('End')
  await page.keyboard.insertText(' with a local edit')
  await expect(statementInput).toHaveValue('Applied synthetic statement revision with a local edit')
  await statementInput.press('Control+z')
  await expect(statementInput).toHaveValue('Applied synthetic statement revision')
  await statementInput.press('Control+Shift+z')
  await expect(statementInput).toHaveValue('Applied synthetic statement revision with a local edit')
  await statementInput.press('Control+z')
  await expect(statement).not.toHaveAttribute('data-draft', 'true')
  await statement.evaluate(node => node.focus())
  await statement.press('Control+z')
  await expect(statementInput).toHaveValue('Preserve **literal marker characters** as plain statement text.')
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic unapplied prayer draft')
  await expect(page.locator('#history-status')).toContainText('Unapplied drafts are separate')
  await statement.press('Control+Shift+z')
  await expect(statementInput).toHaveValue('Applied synthetic statement revision')
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic unapplied prayer draft')

  await page.locator('#add-screen-button').click()
  await page.locator('#screen-label-input').fill('Second screen')
  await page.locator('#screen-dialog-submit').click()
  await page.getByRole('button', { name: 'Select Test', exact: true }).click()
  await page.getByRole('button', { name: 'Select Test', exact: true }).press('ArrowDown')
  await expect(page.locator('#screen-heading')).toHaveText('Second screen')
  await expect(page.getByRole('button', { name: 'Select Second screen', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Select Second screen', exact: true }).press('ArrowUp')
  await expect(page.locator('#screen-heading')).toHaveText('BM-TEST all Content Blocks')
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic unapplied prayer draft')

  await fillPath(statement, 'fields.Text', 'Second synthetic statement revision')
  const apply = statement.locator('[data-editor-action="apply-block"]')
  await apply.evaluate(node => node.scrollIntoView({ block: 'center' }))
  const before = await page.evaluate(() => globalThis.scrollY)
  await applyBlock(page, statement)
  await expect(page.locator('#notice-text')).toContainText('Applied 1 atomic Content Block operation')
  expect(await page.evaluate(() => globalThis.scrollY)).toBe(before)
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic unapplied prayer draft')
})


test('block jump, global drafts, live regions, and sticky panels support long desktop authoring', async ({ page }) => {
  await openFixture(page)
  const jump = page.locator('#block-jump')
  await expect(jump.locator('option')).toHaveCount(10)
  await expect(page.locator('#draft-indicator')).toBeHidden()
  await expect(page.locator('#validation-summary')).toHaveAttribute('role', 'status')
  await expect(page.locator('#validation-summary')).toHaveAttribute('aria-live', 'polite')
  await expect(page.locator('#validation-summary')).toHaveAttribute('aria-atomic', 'true')

  const prayer = page.locator('[data-block-id="compiler-prayer"]')
  await fillPath(prayer, 'text', 'Synthetic prayer retained during direct navigation')
  await expect(page.locator('#draft-indicator')).toBeVisible()
  await jump.selectOption('compiler-prayer')
  await expect(prayer).toBeFocused()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic prayer retained during direct navigation')
  expect(await prayer.evaluate(node => node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0)
  expect(await prayer.evaluate(node => node.getBoundingClientRect().top)).toBeLessThan(1000)
  expect(await page.evaluate(() => globalThis.scrollY)).toBeGreaterThan(0)

  const panels = await page.evaluate(() => ['.screen-navigator', '.inspector'].map(selector => {
    const panel = document.querySelector(selector)
    const rect = panel.getBoundingClientRect()
    return { position: getComputedStyle(panel).position, top: rect.top, bottom: rect.bottom }
  }))
  for (const panel of panels) {
    expect(panel.position).toBe('sticky')
    expect(panel.top).toBe(0)
    expect(panel.bottom).toBeGreaterThan(0)
  }

  await jump.selectOption('compiler-rich-teaching')
  const teaching = page.locator('[data-block-id="compiler-rich-teaching"]')
  await expect(teaching).toBeFocused()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic prayer retained during direct navigation')
  await teaching.locator('[data-editor-action="rich-format"][data-format="link"]').first().click()
  await expect(page.locator('#notice')).toHaveAttribute('role', 'alert')
  await expect(page.locator('#notice')).toHaveAttribute('aria-live', 'assertive')
  await page.locator('#dismiss-notice').click()
  await expect(page.locator('#notice')).toHaveAttribute('role', 'status')
  await expect(page.locator('#notice')).toHaveAttribute('aria-live', 'polite')

  await applyBlock(page, prayer)
  await expect(page.locator('#draft-indicator')).toBeHidden()
  await expect(page.locator('#notice')).toHaveAttribute('role', 'status')
  await page.locator('#challenge-title').fill('Synthetic metadata draft')
  await expect(page.locator('#draft-indicator')).toBeVisible()
  await page.locator('#challenge-title').fill('BM-TEST Complete Compiler Fixture')
  await expect(page.locator('#draft-indicator')).toBeHidden()
})

test('narrow authoring keeps nested controls, rich lists, drafts, and dialogs within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await openFixture(page)
  const prayer = page.locator('[data-block-id="compiler-prayer"]')
  await fillPath(prayer, 'text', 'Synthetic mobile prayer draft')
  await expect(page.locator('#draft-indicator')).toBeVisible()

  const jump = page.locator('#block-jump')
  await jump.selectOption('compiler-study')
  const study = page.locator('[data-block-id="compiler-study"]')
  await expect(study).toBeFocused()
  const nestedButtons = study.locator('.nested-item-heading .inline-controls .button')
  expect(await nestedButtons.count()).toBeGreaterThan(0)
  for (const button of await nestedButtons.all()) {
    const box = await button.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(375)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }

  await jump.selectOption('compiler-rich-teaching')
  const listRemove = page.locator('[data-block-id="compiler-rich-teaching"] .rich-list-item > .button').first()
  const listBox = await listRemove.boundingBox()
  expect(listBox.x).toBeGreaterThanOrEqual(0)
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(375)
  expect(listBox.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true)
  expect(await page.locator('.screen-navigator').evaluate(node => getComputedStyle(node).position)).toBe('static')
  expect(await page.locator('.inspector').evaluate(node => getComputedStyle(node).position)).toBe('static')
  expect(await page.locator('#screen-list').evaluate(node => getComputedStyle(node).overflowY)).toBe('auto')

  await page.locator('#add-block-button').click()
  await expect(page.locator('#block-dialog')).toBeVisible()
  await expect(page.locator('#block-type')).toBeFocused()
  await page.locator('#block-type').press('Escape')
  await expect(page.locator('#block-dialog')).not.toBeVisible()
  await expect(page.locator('#add-block-button')).toBeFocused()
  await expect(prayer.locator('[data-path="text"]')).toHaveValue('Synthetic mobile prayer draft')
  await expect(page.locator('#draft-indicator')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= globalThis.innerWidth)).toBe(true)
})


test('sustained multi-screen authoring compiles, saves, reopens, and continues without losing work', async ({ page }) => {
  test.setTimeout(60_000)
  await openFixture(page)
  const statement = page.locator('[data-block-id="compiler-statement"]')
  await fillPath(statement, 'fields.Text', 'Synthetic statement retained across screen organization')

  await page.locator('#add-screen-button').click()
  await page.locator('#screen-label-input').fill('Response')
  await page.locator('#screen-heading-input').fill('Synthetic practices of response')
  await page.locator('#screen-dialog-submit').click()
  await expect(page.locator('#screen-heading')).toHaveText('Synthetic practices of response')

  const responseTeaching = await addBlock(page, 'CB1')
  const responseTeachingId = await responseTeaching.getAttribute('data-block-id')
  await responseTeaching.locator('[data-rich-inline]').fill('Grace forms attentive and truthful practice.')
  await applyBlock(page, responseTeaching)
  const responsePrayer = await addBlock(page, 'CB9')
  const responsePrayerId = await responsePrayer.getAttribute('data-block-id')
  await fillPath(responsePrayer, 'text', 'Receive wisdom with humility and practice it with patience.')
  await applyBlock(page, responsePrayer)

  await page.getByRole('button', { name: 'Select Test', exact: true }).click()
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Synthetic statement retained across screen organization')
  await applyBlock(page, statement)
  await page.locator('#undo-button').click()
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Preserve **literal marker characters** as plain statement text.')
  await page.locator('#redo-button').click()
  await expect(statement.locator('[data-path="fields.Text"]')).toHaveValue('Synthetic statement retained across screen organization')

  await page.getByRole('button', { name: 'Select Response', exact: true }).click()
  await expect(page.locator(`[data-block-id="${responseTeachingId}"] [data-rich-inline]`)).toHaveText('Grace forms attentive and truthful practice.')
  await expect(page.locator(`[data-block-id="${responsePrayerId}"] [data-path="text"]`)).toHaveValue('Receive wisdom with humility and practice it with patience.')
  await page.locator('#preflight-button').click()
  await expect(page.locator('#preflight-status')).toContainText('Compilation succeeded')
  await saveAs(page, 'sustained-authoring.berry.md', 'sustained-authoring.berry.md.review.json')

  await page.evaluate(() => {
    globalThis.__berryMarkTestFiles.nextOpen(['sustained-authoring.berry.md', 'sustained-authoring.berry.md.review.json'])
  })
  await page.locator('#open-button').click()
  await expect(page.locator('#document-name')).toHaveText('sustained-authoring.berry.md')
  await page.getByRole('button', { name: 'Select Response', exact: true }).click()
  const reopenedPrayer = page.locator(`[data-block-id="${responsePrayerId}"]`)
  await fillPath(reopenedPrayer, 'text', 'Continued after reopen: practice patience with courage and hope.')
  await applyBlock(page, reopenedPrayer)
  await page.locator('#save-button').click()
  await expect(page.locator('#notice-text')).toContainText('Read-back verification passed')
  const source = await page.evaluate(() => globalThis.__berryMarkTestFiles.text('sustained-authoring.berry.md'))
  expect(source).toContain('Synthetic statement retained across screen organization')
  expect(source).toContain('Grace forms attentive and truthful practice.')
  expect(source).toContain('Continued after reopen: practice patience with courage and hope.')
  expect(source).not.toContain('Receive wisdom with humility and practice it with patience.')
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
  await block.getByRole('button', { name: 'Link in Teaching rich text block 1' }).click()
  await page.locator('#link-url').fill('https://example.com/authoring')
  await page.locator('#apply-link-button').click()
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

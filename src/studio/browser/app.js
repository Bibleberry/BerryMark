import { studioApi } from './api-client.js'
import { renderBlocks } from './block-view.js'
import {
  applyLocalEditorAction,
  applyRichLink,
  captureEditorData,
  changeRichBlockType,
  createEditorData,
  formatRichInline,
  formatRichSelection,
  prepareRichLink,
  rememberRichSelection,
  renderBlockEditors,
  restoreRichCaret,
  richCaretOffset,
  richEditorForControl,
  splitRichAtSelection,
  updateRichToolbar
} from './block-editor.js'
import {
  BLOCK_NAMES,
  BLOCK_TYPES,
  buildBlockOperations,
  creationSpec,
  reconcileBlockDraft,
  sameEditorValue
} from './block-operations.js'
import { fileAccess, isPickerCancellation, meaningfulFileError } from './files.js'
import { recoverReviewCompanion, saveReviewBoundDocument } from './review-state-file.js'

const byId = id => document.getElementById(id)
const state = {
  document: null,
  selectedScreenId: null,
  savedDigest: null,
  manuscriptHandle: null,
  reviewHandle: null,
  reviewRecovery: null,
  hostDiagnostics: [],
  partialSave: null,
  metadataBaseline: null,
  metadataDraft: null,
  blockDrafts: new Map(),
  preflight: null,
  focusAfterRender: null,
  revealFocusAfterRender: false,
  renderedDocumentId: null,
  renderedScreenId: null,
  screenPositions: new Map(),
  busy: false,
  screenDialogMode: null,
  blockDialog: null,
  lastBlockType: 'CB1',
  saveDialog: null,
  linkDialog: null
}

function isDirty() {
  return Boolean(state.document && (state.savedDigest === null || state.document.sourceSha256 !== state.savedDigest))
}

function hasUnappliedBlockDrafts() {
  return [...state.blockDrafts.values()].some(draft => draft.dirty)
}

function hasUnappliedDrafts() {
  return Boolean(state.metadataDraft || hasUnappliedBlockDrafts())
}

function updateGlobalDraftIndicator() {
  byId('draft-indicator').hidden = !hasUnappliedDrafts()
}

function findBlock(id) {
  for (const screen of state.document?.screens ?? []) {
    const block = screen.blocks.find(item => item.id === id)
    if (block) return { block, screen }
  }
  return null
}

function currentFocusToken() {
  const active = document.activeElement
  if (!active || active === document.body) return null
  if (active.id) return { id: active.id }
  if (!active.dataset.focusKey) return null
  const blockId = active.closest('.block-editor')?.dataset.blockId
  const token = { blockId, focusKey: active.dataset.focusKey }
  if (active.matches('[data-rich-inline]')) token.richOffset = richCaretOffset(active)
  if (active.selectionStart != null) {
    token.fieldSelection = [active.selectionStart, active.selectionEnd, active.selectionDirection]
  }
  return token
}

function restoreFocus(token) {
  if (!token) return null
  let target = token.id ? byId(token.id) : null
  if (token.blockId) {
    const article = [...byId('block-list').children].find(node => node.dataset.blockId === token.blockId)
    if (!article) return null
    target = article.dataset.focusKey === token.focusKey ? article
      : [...article.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === token.focusKey)
  } else if (token.focusKey) {
    target = [...document.querySelectorAll('[data-focus-key]')].find(node =>
      node.dataset.focusKey === token.focusKey && !node.closest('.block-editor'))
  }
  target?.focus({ preventScroll: true })
  if (target && document.activeElement === target) {
    if (target.matches('[data-rich-inline]')) restoreRichCaret(target, token.richOffset ?? 0)
    if (token.fieldSelection) target.setSelectionRange(...token.fieldSelection)
  }
  return target ?? null
}

function captureWorkspacePosition() {
  const workspace = byId('workspace')
  const internal = workspace.scrollHeight > workspace.clientHeight + 1
  const visibleTop = internal ? workspace.getBoundingClientRect().top : 0
  const articles = [...byId('block-list').querySelectorAll('.content-block')]
  const anchor = articles.find(article => article.getBoundingClientRect().bottom > visibleTop) ?? articles[0]
  return {
    scrollTop: workspace.scrollTop,
    pageY: globalThis.scrollY,
    internal,
    blockId: anchor?.dataset.blockId ?? null,
    offset: anchor ? anchor.getBoundingClientRect().top - visibleTop : 0
  }
}

function restoreWorkspacePosition(position) {
  if (!position) return
  const workspace = byId('workspace')
  globalThis.scrollTo({ top: position.pageY })
  workspace.scrollTop = position.scrollTop
  const article = position.blockId
    ? [...byId('block-list').querySelectorAll('.content-block')].find(node => node.dataset.blockId === position.blockId)
    : null
  if (!article) return
  const internal = workspace.scrollHeight > workspace.clientHeight + 1
  const visibleTop = internal ? workspace.getBoundingClientRect().top : 0
  const offset = article.getBoundingClientRect().top - visibleTop
  if (internal) workspace.scrollTop += offset - position.offset
  else globalThis.scrollBy({ top: offset - position.offset })
}

function positionKey(documentId, screenId) {
  return `${documentId ?? 'none'}:${screenId ?? 'none'}`
}

function showNotice(message, kind = 'info') {
  const notice = byId('notice')
  byId('notice-text').textContent = message
  notice.dataset.kind = kind
  notice.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  notice.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite')
  notice.hidden = false
}

function clearNotice() {
  const notice = byId('notice')
  notice.hidden = true
  notice.setAttribute('role', 'status')
  notice.setAttribute('aria-live', 'polite')
  byId('notice-text').textContent = ''
}

function valueLabel(value) {
  if (value === undefined) return 'Missing'
  if (value === null) return 'Explicit null'
  if (value === '') return 'Empty authored value'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

function screenName(screen) {
  return screen?.label || screen?.heading || 'Untitled screen'
}

function currentScreen() {
  return state.document?.screens.find(screen => screen.id === state.selectedScreenId) ?? state.document?.screens[0] ?? null
}

function selectScreen(id) {
  if (!state.document?.screens.some(screen => screen.id === id)) return
  captureActiveBlockDraft()
  state.selectedScreenId = id
  state.focusAfterRender = { focusKey: `screen:${id}:select` }
  state.revealFocusAfterRender = false
  render()
}

function confirmAction(message) {
  return globalThis.confirm(message)
}

function navigateToDiagnostic(target) {
  const located = findBlock(target.blockId)
  if (!located) return
  state.selectedScreenId = located.screen.id
  state.focusAfterRender = {
    blockId: target.blockId,
    focusKey: target.nestedId
      ? `nested:${target.nestedId}:first`
      : target.section ? `section:${target.section}:title` : 'apply'
  }
  render()
  const article = [...byId('block-list').querySelectorAll('.content-block')].find(node => node.dataset.blockId === target.blockId)
  article?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  if (target.field) {
    const scope = target.nestedId
      ? [...article.querySelectorAll('[data-nested-id]')].find(node => node.dataset.nestedId === target.nestedId)
      : target.section ? article.querySelector(`[data-section="${target.section}"]`) : article
    const control = scope?.querySelector(`[data-path="fields.${target.field}"]`)
    control?.focus({ preventScroll: true })
  }
}

function ensureDiscardAllowed() {
  if (hasUnappliedDrafts()) {
    return confirmAction('This document has unapplied edits. Continue and discard those drafts and any unsaved changes? The last saved file will not be changed.')
  }
  return !isDirty() || confirmAction('This document has unsaved changes. Continue and discard those working changes? The last saved file will not be changed.')
}

function createButton(label, className, action, ariaLabel = label) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.textContent = label
  button.setAttribute('aria-label', ariaLabel)
  button.addEventListener('click', action)
  return button
}

function captureBlockDraft(article, { force = false } = {}) {
  const id = article?.dataset.blockId
  const located = findBlock(id)
  if (!located || !state.document.editable) return null
  let draft = state.blockDrafts.get(id)
  if (!draft) {
    const data = createEditorData(located.block, state.document.richText)
    draft = {
      data,
      baseline: structuredClone(data),
      baseDigest: state.document.targets[id],
      baseRevision: state.document.revision,
      dirty: false,
      conflict: false
    }
  }
  if (draft.rebaseConflicts?.length) return draft
  captureEditorData(article, draft.data, draft.baseline)
  draft.dirty = force || draft.conflict || !sameEditorValue(draft.data, draft.baseline)
  if (draft.dirty) state.blockDrafts.set(id, draft)
  else state.blockDrafts.delete(id)
  return draft.dirty ? draft : null
}

function captureActiveBlockDraft() {
  const article = document.activeElement?.closest?.('.block-editor')
  if (article) captureBlockDraft(article)
}

function updateDraftIndicators(article, draft) {
  article.dataset.draft = String(Boolean(draft?.dirty))
  const reset = article.querySelector('[data-editor-action="reset-draft"]')
  if (reset) reset.hidden = !draft?.dirty
  const note = article.querySelector('.block-draft-note')
  if (note && draft?.dirty) note.textContent = `Unapplied edits · based on revision ${draft.baseRevision}. Apply commits this block as one atomic group.`
  if (note && !draft?.dirty) note.textContent = 'Edit fields locally, then Apply. Saving the manuscript remains a separate action.'
  updateGlobalDraftIndicator()
}

function renderPreflight() {
  const panel = byId('preflight-panel')
  panel.hidden = !state.document
  byId('preflight-button').disabled = !state.document || state.busy
  if (!state.document) return
  const preflight = state.preflight
  const current = preflight && preflight.id === state.document.id &&
    preflight.revision === state.document.revision && preflight.sourceSha256 === state.document.sourceSha256
  byId('preflight-status').textContent = !preflight
    ? 'No compilation preflight has been run for this working document.'
    : !current
      ? 'The working document changed after the last preflight. Run it again for the current source.'
      : preflight.result.ok
        ? 'Compilation succeeded and produced a local candidate. This is not editorial approval, Sanity import, or publication readiness.'
        : 'Compilation did not produce a candidate. Review the compilation diagnostics; the source remains unchanged.'
  byId('preflight-details').hidden = !current
  if (current) {
    byId('preflight-output').textContent = JSON.stringify({
      ok: preflight.result.ok,
      sourceSha256: preflight.result.sourceSha256,
      candidateScreens: preflight.result.sanityCandidate?.screens?.length ?? 0,
      diagnostics: preflight.result.diagnostics,
      reviewReport: preflight.result.reviewReport
    }, null, 2)
  }
}

function renderScreens() {
  const list = byId('screen-list')
  list.replaceChildren()
  const screens = state.document?.screens ?? []
  byId('screen-count').textContent = state.document
    ? `${screens.length} ordered ${screens.length === 1 ? 'screen' : 'screens'}`
    : 'Open or create a document to begin.'
  screens.forEach((screen, index) => {
    const item = document.createElement('li')
    item.className = 'screen-item'
    item.dataset.selected = String(screen.id === currentScreen()?.id)
    item.dataset.screenId = screen.id
    const select = createButton('', 'screen-select', () => selectScreen(screen.id), `Select ${screenName(screen)}`)
    select.dataset.focusKey = `screen:${screen.id}:select`
    select.setAttribute('aria-current', screen.id === currentScreen()?.id ? 'page' : 'false')
    const number = document.createElement('span')
    number.className = 'screen-number'
    number.textContent = String(index + 1).padStart(2, '0')
    const names = document.createElement('span')
    const primary = document.createElement('span')
    primary.className = 'screen-primary'
    primary.textContent = screenName(screen)
    const secondary = document.createElement('span')
    secondary.className = 'screen-secondary'
    secondary.textContent = `${screen.blocks.length} ${screen.blocks.length === 1 ? 'block' : 'blocks'}`
    names.append(primary, secondary)
    select.append(number, names)
    const controls = document.createElement('div')
    controls.className = 'screen-controls'
    controls.append(
      createButton('↑', '', () => moveScreen(screen.id, index - 1), `Move ${screenName(screen)} up`),
      createButton('↓', '', () => moveScreen(screen.id, index + 1), `Move ${screenName(screen)} down`),
      createButton('Edit', '', () => openScreenDialog('edit', screen), `Edit ${screenName(screen)}`),
      createButton('Remove', 'remove-screen', () => removeScreen(screen), `Remove ${screenName(screen)}`)
    )
    controls.children[0].disabled = state.busy || !state.document.editable || index === 0
    controls.children[1].disabled = state.busy || !state.document.editable || index === screens.length - 1
    controls.children[2].disabled = state.busy || !state.document.editable
    controls.children[3].disabled = state.busy || !state.document.editable
    item.append(select, controls)
    list.append(item)
  })
}

function renderBlockJump(screen) {
  const select = byId('block-jump')
  const blocks = screen?.blocks ?? []
  select.replaceChildren()
  const placeholder = document.createElement('option')
  placeholder.value = ''
  placeholder.textContent = blocks.length ? 'Choose a Content Block…' : 'No Content Blocks'
  select.append(placeholder)
  blocks.forEach((block, index) => {
    const option = document.createElement('option')
    option.value = block.id
    option.textContent = `Block ${index + 1} of ${blocks.length} · ${BLOCK_NAMES[block.type] ?? block.type} · ${block.id}`
    select.append(option)
  })
  select.value = ''
  select.disabled = !blocks.length || state.busy
}

const metadataControls = ['challenge-title', 'challenge-slug', 'challenge-type', 'summary-state', 'challenge-summary']

function readMetadataForm() {
  return Object.fromEntries(metadataControls.map(id => [id, byId(id).value]))
}

function updateMetadataDraft() {
  const form = readMetadataForm()
  state.metadataDraft = metadataControls.some(id => form[id] !== state.metadataBaseline[id]) ? form : null
  byId('metadata-draft-note').hidden = !state.metadataDraft
  updateGlobalDraftIndicator()
}

function renderMetadata() {
  const metadata = state.document?.metadata
  const editable = Boolean(state.document?.editable && !state.busy)
  byId('metadata-form').hidden = !state.document
  byId('readonly-metadata').hidden = !state.document
  byId('metadata-intro').textContent = !state.document
    ? 'No manuscript is open.'
    : state.document.editable
      ? 'Required fields may remain incomplete while you compose. Optional values distinguish missing, null, and authored content.'
      : 'This manuscript is read-only because its structure is unsupported or unsafe for targeted editing.'
  if (!state.document) return
  byId('challenge-title').value = metadata?.challenge?.title ?? ''
  byId('challenge-slug').value = metadata?.challenge?.slug ?? ''
  byId('challenge-type').value = metadata?.challenge?.type ?? ''
  const summary = metadata?.challenge?.summary
  const summaryState = summary === undefined ? 'missing' : summary === null ? 'null' : 'authored'
  byId('summary-state').value = summaryState
  byId('challenge-summary').value = summary ?? ''
  state.metadataBaseline = readMetadataForm()
  if (state.metadataDraft) {
    for (const id of metadataControls) byId(id).value = state.metadataDraft[id]
  }
  updateMetadataDraft()
  updateSummaryState()
  for (const id of ['challenge-title', 'challenge-slug', 'challenge-type', 'summary-state', 'apply-metadata']) byId(id).disabled = !editable
  byId('challenge-summary').disabled = !editable || byId('summary-state').value !== 'authored'

  const values = byId('publishing-values')
  values.replaceChildren()
  const entries = [
    ['Release date', metadata?.publishing?.releaseAt],
    ['Approval status', metadata?.editorial?.approvalStatus],
    ['Approved by', metadata?.editorial?.approvedBy],
    ['Approved at', metadata?.editorial?.approvedAt],
    ['Scripture translation', metadata?.scripture?.translation],
    ['Scripture rights confirmed', metadata?.scripture?.usageRightsConfirmed]
  ]
  for (const [label, value] of entries) {
    const row = document.createElement('div')
    const term = document.createElement('dt')
    term.textContent = label
    const description = document.createElement('dd')
    description.textContent = valueLabel(value)
    if (value === undefined || value === null) description.className = 'value-missing'
    row.append(term, description)
    values.append(row)
  }
}

function updateSummaryState() {
  const value = byId('summary-state').value
  byId('challenge-summary').disabled = Boolean(state.busy || !state.document?.editable || value !== 'authored')
  byId('summary-state-description').textContent = value === 'authored'
    ? 'Authored text, including an intentionally empty string, is stored as a value.'
    : value === 'null'
      ? 'Explicit null records an intentional empty value; it is not the same as a missing key.'
      : 'Missing removes the optional summary key from front matter.'
}

function renderDiagnostics() {
  const engineDiagnostics = state.document?.diagnostics ?? []
  const diagnostics = [...state.hostDiagnostics, ...engineDiagnostics]
  byId('diagnostic-count').textContent = String(diagnostics.length)
  const list = byId('diagnostic-list')
  list.replaceChildren()
  for (const diagnostic of diagnostics) {
    const item = document.createElement('li')
    item.className = 'diagnostic-item'
    item.dataset.severity = diagnostic.severity ?? 'info'
    const heading = document.createElement('strong')
    heading.textContent = `${diagnostic.severity ?? 'info'} · ${diagnostic.code ?? 'Studio'}`
    const message = document.createElement('p')
    message.textContent = diagnostic.message
    item.append(heading, message)
    if (diagnostic.line) {
      const location = document.createElement('span')
      location.className = 'diagnostic-location'
      location.textContent = `Line ${diagnostic.line}${diagnostic.column ? `, column ${diagnostic.column}` : ''}`
      item.append(location)
    }
    if (diagnostic.studioTarget?.blockId && findBlock(diagnostic.studioTarget.blockId)) {
      item.append(createButton('Open targeted editor', 'diagnostic-target', () => navigateToDiagnostic(diagnostic.studioTarget)))
    }
    list.append(item)
  }
  byId('no-diagnostics').hidden = diagnostics.length > 0
  byId('no-diagnostics').textContent = state.document ? 'No diagnostics. The working document is valid.' : 'No document diagnostics to display.'
  const recovery = byId('review-recovery')
  recovery.hidden = !state.reviewRecovery || state.reviewRecovery.status === 'matched'
  recovery.textContent = state.reviewRecovery?.message ?? ''
}

function render() {
  const priorDocumentId = state.renderedDocumentId
  const priorScreenId = state.renderedScreenId
  const priorPosition = captureWorkspacePosition()
  if (priorDocumentId && priorScreenId) state.screenPositions.set(positionKey(priorDocumentId, priorScreenId), priorPosition)
  const document = state.document
  const selected = currentScreen()
  if (selected && state.selectedScreenId !== selected.id) state.selectedScreenId = selected.id
  byId('welcome-view').hidden = Boolean(document)
  byId('document-view').hidden = !document || !selected
  byId('no-screen-view').hidden = !document || Boolean(selected)
  byId('document-name').textContent = document?.filename ?? 'No document open'
  byId('unsaved-indicator').hidden = !isDirty()
  updateGlobalDraftIndicator()
  byId('save-button').disabled = !document || state.busy
  byId('save-as-button').disabled = !document || state.busy
  byId('new-button').disabled = state.busy
  byId('open-button').disabled = state.busy
  byId('add-screen-button').disabled = !document?.editable || state.busy
  byId('empty-add-screen').disabled = !document?.editable || state.busy
  byId('edit-screen-button').disabled = !document?.editable || state.busy
  byId('add-block-button').disabled = !selected || !document?.editable || state.busy
  byId('empty-add-block').disabled = !selected || !document?.editable || state.busy
  byId('undo-button').disabled = !document?.canUndo || state.busy
  byId('redo-button').disabled = !document?.canRedo || state.busy
  byId('history-status').textContent = hasUnappliedDrafts()
    ? 'Unapplied drafts are separate and preserved by applied-history undo/redo.'
    : 'Undo/redo changes applied document state; field drafts use native editing undo.'
  const status = document?.status ?? 'empty'
  byId('validation-summary').dataset.status = status
  byId('validation-text').textContent = {
    empty: 'No document',
    valid: 'Valid working document',
    incomplete: 'Incomplete working document',
    unsupported: 'Unsupported · read-only'
  }[status]
  byId('validation-summary').querySelector('.status-symbol').textContent = { empty: '—', valid: '✓', incomplete: '!', unsupported: '×' }[status]

  renderScreens()
  renderBlockJump(selected)
  if (document && selected) {
    const index = document.screens.indexOf(selected)
    byId('screen-position').textContent = `Screen ${index + 1} of ${document.screens.length} · ${selected.blocks.length} Content ${selected.blocks.length === 1 ? 'Block' : 'Blocks'}`
    byId('screen-heading').textContent = selected.heading || screenName(selected)
    byId('screen-label').textContent = selected.label ? `${selected.label} · ID ${selected.id}` : `ID ${selected.id}`
    byId('empty-screen').hidden = selected.blocks.length > 0
    if (document.editable) {
      renderBlockEditors(byId('block-list'), selected, {
        document,
        drafts: state.blockDrafts,
        busy: state.busy
      })
    } else {
      renderBlocks(byId('block-list'), selected)
    }
  } else {
    byId('block-list').replaceChildren()
  }
  renderMetadata()
  renderDiagnostics()
  renderPreflight()
  const pendingFocus = state.focusAfterRender
  const revealFocus = state.revealFocusAfterRender
  state.focusAfterRender = null
  state.revealFocusAfterRender = false
  const focused = restoreFocus(pendingFocus)
  if (focused && revealFocus) focused.scrollIntoView({ block: 'nearest' })
  const nextDocumentId = document?.id ?? null
  const nextScreenId = selected?.id ?? null
  if (priorDocumentId === nextDocumentId && priorScreenId === nextScreenId && !revealFocus) {
    restoreWorkspacePosition(priorPosition)
  } else if (priorDocumentId === nextDocumentId && priorScreenId !== nextScreenId) {
    const savedPosition = state.screenPositions.get(positionKey(nextDocumentId, nextScreenId))
    if (savedPosition) restoreWorkspacePosition(savedPosition)
    else {
      byId('workspace').scrollTop = 0
      globalThis.scrollTo({ top: 0 })
    }
  }
  state.renderedDocumentId = nextDocumentId
  state.renderedScreenId = nextScreenId
}

async function runBusy(action) {
  if (state.busy) return
  captureActiveBlockDraft()
  const focus = currentFocusToken()
  state.busy = true
  render()
  try {
    await action()
  } finally {
    state.busy = false
    const intentionalFocus = state.focusAfterRender
    render()
    if (!intentionalFocus) restoreFocus(focus)
  }
}

function adoptDocument(document, {
  savedDigest = null,
  manuscriptHandle = null,
  reviewHandle = null,
  reviewRecovery = null,
  hostDiagnostics = [],
  metadataDraft = null,
  blockDrafts = null,
  selectedScreenId = document.screens[0]?.id ?? null
} = {}) {
  state.document = document
  state.selectedScreenId = selectedScreenId
  state.savedDigest = savedDigest
  state.manuscriptHandle = manuscriptHandle
  state.reviewHandle = reviewHandle
  state.reviewRecovery = reviewRecovery
  state.hostDiagnostics = hostDiagnostics
  state.metadataDraft = metadataDraft
  state.blockDrafts = blockDrafts ?? new Map()
  state.preflight = null
  state.focusAfterRender = null
  state.revealFocusAfterRender = false
  state.screenPositions = new Map()
  state.partialSave = null
}

async function openDocument() {
  if (!ensureDiscardAllowed()) return
  let handles
  try {
    showNotice('In Chromium’s picker, select one .berry.md manuscript and, when available, its matching .berry.md.review.json companion together.')
    handles = await fileAccess.openManuscript()
  } catch (error) {
    if (!isPickerCancellation(error)) showNotice(meaningfulFileError(error), 'error')
    return
  }
  const manuscripts = (handles ?? []).filter(handle => handle.name.endsWith('.berry.md'))
  const companions = (handles ?? []).filter(handle => handle.name.endsWith('.json'))
  if (manuscripts.length !== 1 || companions.length > 1) {
    showNotice('Select exactly one .berry.md manuscript and no more than one JSON review companion. No document was replaced.', 'error')
    return
  }
  const manuscriptHandle = manuscripts[0]
  const reviewHandle = companions[0] ?? null
  await runBusy(async () => {
    try {
      const manuscript = await fileAccess.readHandle(manuscriptHandle)
      const reviewText = reviewHandle ? (await fileAccess.readHandle(reviewHandle)).text : null
      const recovery = recoverReviewCompanion(manuscript.sourceSha256, reviewText)
      const opened = await studioApi.open({
        source: manuscript.text,
        filename: manuscriptHandle.name,
        reviewState: recovery.reviewState ?? undefined
      })
      adoptDocument(opened, {
        savedDigest: manuscript.sourceSha256,
        manuscriptHandle,
        reviewHandle,
        reviewRecovery: recovery,
        hostDiagnostics: recovery.status === 'matched' ? [] : [{ severity: recovery.status.startsWith('recovered') ? 'warning' : 'info', code: 'BM_STUDIO_REVIEW_COMPANION', message: recovery.message }]
      })
      showNotice(recovery.status === 'matched' ? 'Manuscript and matching review history opened.' : 'Manuscript opened without changing its source.', recovery.status.startsWith('recovered') ? 'info' : 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

function openNewDialog() {
  if (!ensureDiscardAllowed()) return
  byId('new-filename').value = 'untitled.berry.md'
  byId('new-title').value = ''
  byId('new-dialog').showModal()
  byId('new-filename').focus()
}

async function createDocument(event) {
  event.preventDefault()
  const filename = byId('new-filename').value.trim()
  const title = byId('new-title').value
  byId('new-dialog').close()
  await runBusy(async () => {
    try {
      let document = await studioApi.create({ filename })
      if (title) document = await studioApi.mutate(document, 'metadata.set', { path: 'challenge.title', value: title })
      adoptDocument(document)
      showNotice('New incomplete document created. Add a screen and save when you are ready.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

function openScreenDialog(mode, screen = null) {
  if (!state.document?.editable) return
  state.screenDialogMode = { mode, id: screen?.id ?? null }
  byId('screen-dialog-title').textContent = mode === 'add' ? 'Add a screen' : 'Edit screen'
  byId('screen-dialog-submit').textContent = mode === 'add' ? 'Add screen' : 'Apply screen changes'
  byId('screen-label-input').value = screen?.label ?? ''
  byId('screen-heading-input').value = screen?.heading ?? ''
  byId('screen-id-note').textContent = mode === 'add'
    ? 'Studio generates and preserves the semantic ID. You never need to manage it.'
    : `Semantic ID · ${screen.id} · This identity will not change.`
  byId('screen-dialog').showModal()
  byId('screen-label-input').focus()
}

async function submitScreen(event) {
  event.preventDefault()
  const mode = state.screenDialogMode
  const label = byId('screen-label-input').value
  const headingText = byId('screen-heading-input').value
  if (!mode || !label.trim()) return
  byId('screen-dialog').close()
  await runBusy(async () => {
    try {
      const heading = headingText ? headingText : null
      const response = mode.mode === 'add'
        ? await studioApi.mutate(state.document, 'screen.add', { label, heading })
        : await studioApi.mutate(state.document, 'screen.update', { id: mode.id, label, heading })
      state.document = response
      state.selectedScreenId = mode.mode === 'add' ? response.result : mode.id
      state.hostDiagnostics = []
      showNotice(mode.mode === 'add' ? 'Screen added with a stable semantic ID.' : 'Screen label and heading updated; its semantic ID is unchanged.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function moveScreen(id, index) {
  if (!state.document?.editable) return
  await runBusy(async () => {
    try {
      state.document = await studioApi.mutate(state.document, 'screen.move', { id, index })
      state.selectedScreenId = id
      showNotice('Screen order updated. Semantic IDs are unchanged.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function removeScreen(screen) {
  if (!state.document?.editable) return
  if (!confirmAction(`Remove “${screenName(screen)}” and all of its Content Blocks from the working document?\n\nThis does not change the file until you save. Cancel keeps the screen.`)) return
  await runBusy(async () => {
    try {
      const oldIndex = state.document.screens.findIndex(item => item.id === screen.id)
      state.document = await studioApi.mutate(state.document, 'screen.remove', { id: screen.id })
      state.selectedScreenId = state.document.screens[Math.min(oldIndex, state.document.screens.length - 1)]?.id ?? null
      showNotice('Screen removed from the working document. Save to write the change.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function applyMetadata(event) {
  event.preventDefault()
  if (!state.document?.editable || state.busy) return
  updateMetadataDraft()
  const form = readMetadataForm()
  const baseline = state.metadataBaseline
  const operations = []
  for (const field of ['title', 'slug', 'type']) {
    const id = `challenge-${field}`
    if (form[id] !== baseline[id]) {
      operations.push({ operation: 'metadata.set', payload: { path: `challenge.${field}`, value: form[id] } })
    }
  }
  const path = 'challenge.summary'
  const summaryState = form['summary-state']
  const summaryStateChanged = summaryState !== baseline['summary-state']
  if (summaryState === 'missing' && summaryStateChanged) {
    operations.push({ operation: 'metadata.delete', payload: { path } })
  } else if (summaryState === 'null' && summaryStateChanged) {
    operations.push({ operation: 'metadata.set', payload: { path, value: null } })
  } else if (summaryState === 'authored' && (summaryStateChanged || form['challenge-summary'] !== baseline['challenge-summary'])) {
    operations.push({ operation: 'metadata.set', payload: { path, value: form['challenge-summary'] } })
  }
  if (!operations.length) {
    if (state.metadataDraft) {
      state.metadataDraft = null
      renderMetadata()
    }
    showNotice('No document information changes to apply.')
    return
  }
  await runBusy(async () => {
    try {
      state.document = await studioApi.mutateGroup(state.document, operations)
      state.metadataDraft = null
      const count = operations.length
      showNotice(`Applied ${count} document information ${count === 1 ? 'change' : 'changes'}. Save to write them to the manuscript.`, 'success')
    } catch (error) {
      const outcome = error.status >= 400 && error.status < 500
        ? 'No document information changes were applied.'
        : 'Studio could not confirm whether the changes were applied.'
      showNotice(`${outcome} Your inputs are still in the form. ${meaningfulFileError(error)}`, 'error')
    }
  })
}

function updateSaveDialog() {
  const selection = state.saveDialog
  byId('save-manuscript-name').textContent = selection?.manuscriptHandle?.name ?? 'Not selected'
  byId('save-review-name').textContent = selection?.reviewHandle?.name ?? 'Not selected'
  byId('confirm-save-destinations').disabled = !selection?.manuscriptHandle || !selection?.reviewHandle
  byId('save-dialog-title').textContent = selection?.saveAs ? 'Save As — choose destinations' : 'Choose a review companion'
}

function openSaveDialog(saveAs) {
  state.saveDialog = {
    saveAs,
    manuscriptHandle: saveAs ? null : state.manuscriptHandle,
    reviewHandle: saveAs ? null : state.reviewHandle
  }
  updateSaveDialog()
  byId('save-dialog').showModal()
}

async function chooseSaveManuscript() {
  if (!state.saveDialog) return
  try {
    const handle = await fileAccess.saveManuscript(state.document.filename || 'untitled.berry.md')
    if (!handle?.name.endsWith('.berry.md')) throw new Error('Choose a filename ending in .berry.md so the authored product remains a BerryMark manuscript.')
    state.saveDialog.manuscriptHandle = handle
    updateSaveDialog()
  } catch (error) {
    if (!isPickerCancellation(error)) showNotice(meaningfulFileError(error), 'error')
  }
}

async function chooseSaveReview() {
  if (!state.saveDialog) return
  try {
    const manuscriptName = state.saveDialog.manuscriptHandle?.name ?? state.document.filename
    state.saveDialog.reviewHandle = await fileAccess.saveReviewCompanion(manuscriptName)
    updateSaveDialog()
  } catch (error) {
    if (!isPickerCancellation(error)) showNotice(meaningfulFileError(error), 'error')
  }
}

async function submitSaveDestinations(event) {
  event.preventDefault()
  const selection = state.saveDialog
  if (!selection?.manuscriptHandle || !selection?.reviewHandle) return
  byId('save-dialog').close()
  await saveDocument(selection.saveAs, {
    manuscriptHandle: selection.manuscriptHandle,
    reviewHandle: selection.reviewHandle
  })
}

async function saveDocument(saveAsRequested = false, destinations = null) {
  if (!state.document || state.busy) return
  captureActiveBlockDraft()
  if (!destinations && hasUnappliedDrafts() && !confirmAction('Unapplied editor drafts are not included in the manuscript save. Continue saving the last applied working document? Cancel preserves every draft without writing either file.')) return
  const saveAs = saveAsRequested || !state.manuscriptHandle
  if (!destinations && (saveAs || !state.reviewHandle)) {
    openSaveDialog(saveAs)
    return
  }
  await runBusy(async () => {
    const manuscriptHandle = destinations?.manuscriptHandle ?? state.manuscriptHandle
    const reviewHandle = destinations?.reviewHandle ?? state.reviewHandle
    let serialized = null
    try {
      if (!manuscriptHandle?.name.endsWith('.berry.md')) throw new Error('Choose a filename ending in .berry.md so the authored product remains a BerryMark manuscript.')
      if (!reviewHandle) throw new Error('Choose a review companion destination before saving. No manuscript write has occurred.')
      if (manuscriptHandle === reviewHandle || await manuscriptHandle.isSameEntry?.(reviewHandle)) {
        throw new Error('Choose separate files for the manuscript and its review companion.')
      }
      await Promise.all([
        fileAccess.ensureReadWrite(manuscriptHandle),
        fileAccess.ensureReadWrite(reviewHandle)
      ])

      let previousSourceSha256
      if (saveAs) {
        const [destination, reviewExists] = await Promise.all([
          fileAccess.inspectDestination(manuscriptHandle),
          fileAccess.hasExistingContent(reviewHandle)
        ])
        if ((destination.size > 0 || reviewExists) && !confirmAction('The selected destination already contains data. Replace the selected manuscript and/or review companion with this working document?')) return
        previousSourceSha256 = destination.sourceSha256
      } else {
        const destination = await fileAccess.assertUnchanged(manuscriptHandle, [state.savedDigest, state.partialSave?.targetSha256])
        previousSourceSha256 = destination.sourceSha256
      }

      const resetConfirmed = !saveAs && state.reviewRecovery?.requiresResetConfirmation
        ? confirmAction('The current review companion is missing, malformed, or mismatched. Replace it with review state for this manuscript?\n\nThe manuscript source is preserved. Cancel stops the entire save.')
        : false
      if (!saveAs && state.reviewRecovery?.requiresResetConfirmation && !resetConfirmed) return

      serialized = await studioApi.serialize(state.document)
      const store = fileAccess.createStore(manuscriptHandle, reviewHandle, previousSourceSha256)
      const saved = await saveReviewBoundDocument({
        store,
        source: serialized.source,
        sourceSha256: serialized.sourceSha256,
        reviewState: serialized.reviewState,
        previousSourceSha256,
        manuscriptName: manuscriptHandle.name,
        allowCompanionReset: saveAs || resetConfirmed,
        onPhase: phase => {
          if (phase !== 'complete') showNotice(`Saving · ${phase.replaceAll('-', ' ')}…`)
        }
      })

      const manuscriptReadback = await fileAccess.readHandle(manuscriptHandle)
      if (manuscriptReadback.sourceSha256 !== serialized.sourceSha256) throw new Error('The manuscript read-back did not match the engine output. Studio is keeping the document marked unsaved.')
      const reviewReadback = recoverReviewCompanion(serialized.sourceSha256, (await fileAccess.readHandle(reviewHandle)).text)
      if (reviewReadback.status !== 'matched' ||
          JSON.parse(reviewReadback.reviewState).approvalStale !== saved.companion.reviewState.approvalStale) {
        throw new Error('The review companion read-back did not match the finalized review state. Studio is keeping the document marked unsaved.')
      }
      const reopened = await studioApi.open({
        source: serialized.source,
        filename: manuscriptHandle.name,
        reviewState: reviewReadback.reviewState
      })
      adoptDocument(reopened, {
        savedDigest: serialized.sourceSha256,
        manuscriptHandle,
        reviewHandle,
        reviewRecovery: reviewReadback,
        metadataDraft: state.metadataDraft,
        blockDrafts: state.blockDrafts,
        selectedScreenId: state.selectedScreenId
      })
      showNotice('Saved the manuscript and finalized its matching review companion. Read-back verification passed.', 'success')
    } catch (error) {
      if (!saveAs && serialized && error?.phase) state.partialSave = { phase: error.phase, targetSha256: serialized.sourceSha256 }
      if (isPickerCancellation(error)) showNotice('File selection was cancelled. The working document and its unsaved changes are still open.')
      else showNotice(meaningfulFileError(error), 'error')
    }
  })
}

function openAddBlockDialog({ screenId = currentScreen()?.id, index = null, anchorId = null, position = 'append' } = {}) {
  const screen = state.document?.screens.find(item => item.id === screenId)
  if (!screen || !state.document?.editable) return
  captureActiveBlockDraft()
  state.blockDialog = { screenId: screen.id, index: index ?? screen.blocks.length, anchorId, position }
  const select = byId('block-type')
  select.replaceChildren()
  for (const [type, name, description] of BLOCK_TYPES) {
    const option = document.createElement('option')
    option.value = type
    option.textContent = `${type} · ${name}`
    option.title = description
    select.append(option)
  }
  select.value = state.lastBlockType
  byId('block-type-description').textContent = BLOCK_TYPES.find(([type]) => type === select.value)?.[2] ?? ''
  const anchor = anchorId ? findBlock(anchorId)?.block : null
  byId('block-dialog-title').textContent = anchor
    ? `Add ${position} ${BLOCK_NAMES[anchor.type] ?? anchor.type}`
    : 'Add a Content Block'
  byId('block-position-note').textContent = anchor
    ? `The new block will be inserted ${position} ${anchor.id}. Existing semantic IDs and unapplied drafts remain unchanged.`
    : `The new block will be appended to ${screenName(screen)}. Its semantic ID is generated by the document engine.`
  byId('block-dialog-submit').textContent = 'Add block'
  byId('block-dialog').showModal()
  select.focus()
}

async function submitBlock(event) {
  event.preventDefault()
  const type = byId('block-type').value
  const context = state.blockDialog
  const screen = state.document?.screens.find(item => item.id === context?.screenId)
  if (!screen || !type || !context) return
  state.lastBlockType = type
  byId('block-dialog').close()
  await runBusy(async () => {
    try {
      const response = await studioApi.mutate(state.document, 'block.add', {
        screenId: screen.id,
        index: context.index,
        spec: creationSpec(type)
      })
      state.document = response
      state.selectedScreenId = screen.id
      state.focusAfterRender = { blockId: response.result, focusKey: 'block' }
      state.revealFocusAfterRender = true
      state.hostDiagnostics = []
      showNotice(`${type} added ${context.position === 'append' ? 'at the end of the screen' : `${context.position} ${context.anchorId}`} with stable semantic ID ${response.result}. Populate it and Apply its changes; incomplete working states are allowed.`, 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function applyBlock(article) {
  const id = article.dataset.blockId
  const draft = captureBlockDraft(article)
  if (!draft) {
    showNotice('No Content Block changes to apply.')
    return
  }
  if (draft.conflict) return
  let operations
  try {
    operations = buildBlockOperations(draft.baseline, draft.data, draft.baseDigest)
  } catch (error) {
    showNotice(error.message, 'error')
    return
  }
  if (!operations.length) {
    state.blockDrafts.delete(id)
    render()
    showNotice('No Content Block changes to apply.')
    return
  }
  await runBusy(async () => {
    try {
      const response = await studioApi.mutateGroup(state.document, operations)
      state.document = response
      state.blockDrafts.delete(id)
      state.hostDiagnostics = []
      state.focusAfterRender = { blockId: id, focusKey: 'apply' }
      showNotice(`Applied ${operations.length} atomic Content Block ${operations.length === 1 ? 'operation' : 'operations'}. Save to write them to the manuscript.`, 'success')
    } catch (error) {
      if (error.status === 409) {
        draft.conflict = true
        state.blockDrafts.set(id, draft)
        try {
          state.document = await studioApi.get(state.document.id)
        } catch {
          // The original snapshot and the unapplied draft remain intact.
        }
        showNotice(`No Content Block changes were applied. The block or revision changed; your draft is preserved. Review the current block, then rebase or reset the draft. ${meaningfulFileError(error)}`, 'error')
      } else {
        const outcome = error.status >= 400 && error.status < 500
          ? 'No Content Block changes were applied.'
          : 'Studio could not confirm whether the Content Block changes were applied.'
        showNotice(`${outcome} Your draft is preserved. ${meaningfulFileError(error)}`, 'error')
      }
    }
  })
}

async function duplicateBlock(id) {
  const located = findBlock(id)
  if (!located || !state.document?.editable) return
  captureActiveBlockDraft()
  const hadUnappliedDraft = Boolean(state.blockDrafts.get(id)?.dirty)
  await runBusy(async () => {
    try {
      const response = await studioApi.mutate(state.document, 'block.duplicate', {
        id, expectedTargetDigest: state.document.targets[id]
      })
      state.document = response
      state.selectedScreenId = located.screen.id
      state.focusAfterRender = { blockId: response.result, focusKey: 'block' }
      state.revealFocusAfterRender = true
      state.hostDiagnostics = []
      const scriptureReset = ['CB2', 'CB8'].includes(located.block.type)
        ? ' Scripture rights confirmations were cleared and configured practice was reset for explicit author review.'
        : ''
      showNotice(`Duplicated the last applied ${id} as ${response.result}; the engine generated every semantic ID.${hadUnappliedDraft ? ' The original block’s unapplied draft was preserved and not copied.' : ''}${scriptureReset}`, 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function moveBlock(id, destinationScreenId, index) {
  if (!state.document?.editable) return
  await runBusy(async () => {
    try {
      state.document = await studioApi.mutate(state.document, 'block.move', { id, destinationScreenId, index })
      state.selectedScreenId = destinationScreenId
      state.focusAfterRender = { blockId: id, focusKey: 'apply' }
      showNotice('Content Block order updated. Its semantic ID and compiler key are unchanged.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function removeBlock(id) {
  const located = findBlock(id)
  if (!located || !state.document?.editable) return
  if (!confirmAction(`Remove ${id} and all of its nested content from the working document?\n\nThis does not change the file until you save. Cancel keeps the block.`)) return
  await runBusy(async () => {
    try {
      state.document = await studioApi.mutate(state.document, 'block.remove', { id })
      state.blockDrafts.delete(id)
      state.focusAfterRender = { focusKey: 'add-block-button' }
      showNotice('Content Block removed from the working document. Save to write the change.', 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

function rebaseBlockDraft(id, decision) {
  const draft = state.blockDrafts.get(id)
  const located = findBlock(id)
  if (!draft?.conflict || !located) return
  const digest = state.document.targets[id]
  const resolutions = draft.rebaseDigest === digest ? draft.rebaseResolutions : new Map()
  if (decision && draft.rebaseDigest === digest) resolutions.set(decision.key, decision.value)

  const current = createEditorData(located.block, state.document.richText)
  const { data, conflicts } = reconcileBlockDraft(draft.baseline, draft.data, current, resolutions)
  if (conflicts.length) {
    draft.rebaseDigest = digest
    draft.rebaseResolutions = resolutions
    draft.rebaseConflicts = conflicts
    state.focusAfterRender = { blockId: id, focusKey: 'conflict' }
    render()
    showNotice('Choose how to resolve each overlapping change before applying the draft.', 'error')
    return
  }

  draft.data = data
  draft.baseline = current
  draft.baseDigest = digest
  draft.baseRevision = state.document.revision
  draft.conflict = false
  draft.rebaseConflicts = []
  draft.rebaseResolutions = new Map()
  draft.dirty = !sameEditorValue(data, current)
  if (!draft.dirty) state.blockDrafts.delete(id)
  state.focusAfterRender = { blockId: id, focusKey: 'apply' }
  render()
  showNotice(draft.dirty
    ? 'Draft rebased. Untouched fields now show their current values. Review and apply the remaining edits.'
    : 'Draft reconciled. There are no remaining edits to apply.')
}

async function performHistory(direction) {
  if (!state.document || state.busy) return
  await runBusy(async () => {
    try {
      state.document = await studioApi.mutate(state.document, `history.${direction}`, {})
      showNotice(`${direction === 'undo' ? 'Undo' : 'Redo'} restored an exact source and review-state checkpoint. Unapplied drafts were preserved.`, 'success')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

async function runPreflight() {
  if (!state.document || state.busy) return
  await runBusy(async () => {
    try {
      const result = await studioApi.compile(state.document)
      state.preflight = {
        id: state.document.id,
        revision: state.document.revision,
        sourceSha256: state.document.sourceSha256,
        result
      }
      showNotice(result.ok
        ? 'Read-only compilation preflight succeeded. No files, Sanity content, approval, or publication state changed.'
        : 'Read-only compilation preflight completed without a candidate. Review its diagnostics.', result.ok ? 'success' : 'error')
    } catch (error) {
      showNotice(meaningfulFileError(error), 'error')
    }
  })
}

function openRichLinkDialog(editable) {
  const context = editable ? prepareRichLink(editable) : null
  if (!context) {
    showNotice('Place the cursor in a link or select text inside the rich-text block first.', 'error')
    return
  }
  if (!context.canSubmit) {
    showNotice('Select text to create a link, or place the cursor inside an existing link to edit it.', 'error')
    return
  }
  state.linkDialog = { editable }
  byId('link-dialog-title').textContent = context.existing ? 'Edit hyperlink' : 'Create hyperlink'
  byId('link-url').value = context.href
  byId('link-selection-note').textContent = context.existing
    ? 'This existing link can be updated or removed. Its text is selected for editing.'
    : 'The selected text will become the link label.'
  byId('remove-link-button').hidden = !context.existing
  byId('link-dialog').showModal()
  byId('link-url').focus()
  byId('link-url').select()
}

function finishRichLink(remove = false) {
  const editable = state.linkDialog?.editable
  if (!editable) return
  const value = byId('link-url').value.trim()
  if (!remove && !value) return
  byId('link-dialog').close()
  state.linkDialog = null
  const article = editable.closest('.block-editor')
  try {
    if (!applyRichLink(editable, value, remove)) {
      showNotice('Select link text or place the cursor inside an existing link. No formatting changed.', 'error')
      return
    }
    updateDraftIndicators(article, captureBlockDraft(article, { force: true }))
    updateRichToolbar(editable)
  } catch (error) {
    showNotice(error.message, 'error')
  }
}

byId('new-button').addEventListener('click', openNewDialog)
byId('welcome-new').addEventListener('click', openNewDialog)
byId('open-button').addEventListener('click', openDocument)
byId('welcome-open').addEventListener('click', openDocument)
byId('save-button').addEventListener('click', () => saveDocument(false))
byId('save-as-button').addEventListener('click', () => saveDocument(true))
byId('new-form').addEventListener('submit', createDocument)
byId('screen-form').addEventListener('submit', submitScreen)
byId('save-form').addEventListener('submit', submitSaveDestinations)
byId('choose-save-manuscript').addEventListener('click', chooseSaveManuscript)
byId('choose-save-review').addEventListener('click', chooseSaveReview)
byId('metadata-form').addEventListener('submit', applyMetadata)
byId('metadata-form').addEventListener('input', updateMetadataDraft)
byId('summary-state').addEventListener('change', () => {
  updateSummaryState()
  updateMetadataDraft()
})
byId('add-screen-button').addEventListener('click', () => openScreenDialog('add'))
byId('empty-add-screen').addEventListener('click', () => openScreenDialog('add'))
byId('edit-screen-button').addEventListener('click', () => openScreenDialog('edit', currentScreen()))
byId('add-block-button').addEventListener('click', openAddBlockDialog)
byId('empty-add-block').addEventListener('click', openAddBlockDialog)
byId('block-form').addEventListener('submit', submitBlock)
byId('block-jump').addEventListener('change', event => {
  const id = event.target.value
  event.target.value = ''
  if (!id) return
  captureActiveBlockDraft()
  const article = [...byId('block-list').querySelectorAll('.content-block')].find(node => node.dataset.blockId === id)
  if (!article) return
  article.focus({ preventScroll: true })
  article.scrollIntoView({ block: 'start' })
})
byId('link-form').addEventListener('submit', event => {
  event.preventDefault()
  finishRichLink(false)
})
byId('remove-link-button').addEventListener('click', () => finishRichLink(true))
byId('block-type').addEventListener('change', () => {
  byId('block-type-description').textContent = BLOCK_TYPES.find(([type]) => type === byId('block-type').value)?.[2] ?? ''
})
byId('screen-list').addEventListener('keydown', event => {
  const select = event.target.closest('.screen-select')
  if (!select || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const screens = state.document?.screens ?? []
  const current = screens.findIndex(screen => screen.id === select.closest('.screen-item').dataset.screenId)
  if (current < 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? screens.length - 1
    : Math.max(0, Math.min(screens.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))
  if (screens[next]) selectScreen(screens[next].id)
})
byId('undo-button').addEventListener('click', () => performHistory('undo'))
byId('redo-button').addEventListener('click', () => performHistory('redo'))
byId('preflight-button').addEventListener('click', runPreflight)
byId('block-list').addEventListener('click', async event => {
  const link = event.target.closest('.rich-inline a')
  if (link) event.preventDefault()
  const control = event.target.closest('[data-editor-action]')
  if (!control || control.disabled) return
  const article = control.closest('.block-editor')
  if (!article) return
  const id = article.dataset.blockId
  const action = control.dataset.editorAction
  if (action === 'apply-block') return applyBlock(article)
  if (action === 'block-up' || action === 'block-down') {
    const screen = currentScreen()
    const index = screen.blocks.findIndex(block => block.id === id)
    return moveBlock(id, screen.id, index + (action === 'block-up' ? -1 : 1))
  }
  if (action === 'block-add-before' || action === 'block-add-after') {
    const screen = currentScreen()
    const index = screen.blocks.findIndex(block => block.id === id)
    return openAddBlockDialog({
      screenId: screen.id,
      index: index + (action === 'block-add-after' ? 1 : 0),
      anchorId: id,
      position: action === 'block-add-after' ? 'after' : 'before'
    })
  }
  if (action === 'block-duplicate') return duplicateBlock(id)
  if (action === 'block-remove') return removeBlock(id)
  if (action === 'reset-draft') {
    state.blockDrafts.delete(id)
    state.focusAfterRender = { blockId: id, focusKey: 'apply' }
    render()
    return
  }
  if (action === 'rebase-draft') return rebaseBlockDraft(id)
  if (action === 'resolve-draft-conflict') {
    return rebaseBlockDraft(id, { key: control.dataset.conflictKey, value: control.dataset.resolution })
  }
  if (action === 'rich-format') {
    try {
      if (control.dataset.format === 'link') {
        openRichLinkDialog(richEditorForControl(control))
      } else if (formatRichSelection(control)) {
        updateDraftIndicators(article, captureBlockDraft(article, { force: true }))
        updateRichToolbar(richEditorForControl(control))
      } else showNotice('Select text inside the rich-text block before applying formatting. Bold and italic also apply at the cursor for subsequent typing.')
    } catch (error) {
      showNotice(error.message, 'error')
    }
    return
  }
  const draft = captureBlockDraft(article, { force: true })
  if (!draft) return
  const focus = applyLocalEditorAction(article, draft.data, control)
  draft.dirty = true
  state.focusAfterRender = focus ? { blockId: id, focusKey: focus } : null
  render()
})
byId('block-list').addEventListener('input', event => {
  const article = event.target.closest('.block-editor')
  if (!article) return
  if (event.target.matches('[data-path], [data-path-state], [data-rich-inline], [data-rich-block-type]')) {
    updateDraftIndicators(article, captureBlockDraft(article))
  }
})
byId('block-list').addEventListener('change', event => {
  const article = event.target.closest('.block-editor')
  if (!article) return
  if (event.target.dataset.blockAction === 'move-to-screen') {
    return moveBlock(article.dataset.blockId, event.target.value)
  }
  if (event.target.matches('[data-path-state]')) {
    const input = event.target.closest('label').querySelector('[data-path]')
    input.disabled = event.target.value === 'missing'
    updateDraftIndicators(article, captureBlockDraft(article))
  }
  if (event.target.matches('[data-rich-block-type]')) {
    const draft = captureBlockDraft(article, { force: true })
    const row = event.target.closest('.rich-block')
    const region = event.target.closest('[data-rich-region]').dataset.richRegion
    const focusKey = changeRichBlockType(draft.data, region, Number(row.dataset.richBlockIndex), event.target.value)
    state.focusAfterRender = { blockId: article.dataset.blockId, focusKey }
    draft.dirty = true
    render()
  }
})
byId('block-list').addEventListener('mousedown', event => {
  const format = event.target.closest('[data-editor-action="rich-format"]')
  if (format) event.preventDefault()
})
byId('block-list').addEventListener('keyup', event => {
  const editable = event.target.closest('[data-rich-inline]')
  if (editable) {
    rememberRichSelection(editable)
    updateRichToolbar(editable)
  }
})
byId('block-list').addEventListener('mouseup', event => {
  const editable = event.target.closest('[data-rich-inline]')
  if (editable) {
    rememberRichSelection(editable)
    updateRichToolbar(editable)
  }
})
byId('block-list').addEventListener('keydown', event => {
  const editable = event.target.closest('[data-rich-inline]')
  if (editable && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    const article = editable.closest('.block-editor')
    const draft = captureBlockDraft(article, { force: true })
    const focus = splitRichAtSelection(article, draft.data, editable)
    if (focus) {
      draft.dirty = true
      state.focusAfterRender = { blockId: article.dataset.blockId, focusKey: focus }
      render()
    }
    return
  }
  const toolbar = event.target.closest('.rich-block-controls')
  if (toolbar && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    const controls = [...toolbar.querySelectorAll('button:not(:disabled), select:not(:disabled)')]
    const current = controls.indexOf(event.target)
    if (current < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + controls.length) % controls.length
    controls[next]?.focus()
  }
})
byId('block-list').addEventListener('paste', event => {
  if (!event.target.closest('[data-rich-inline]')) return
  event.preventDefault()
  const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
  document.execCommand('insertText', false, text)
  rememberRichSelection(event.target.closest('[data-rich-inline]'))
})
byId('dismiss-notice').addEventListener('click', clearNotice)
for (const button of document.querySelectorAll('[data-close-dialog]')) {
  button.addEventListener('click', () => byId(button.dataset.closeDialog).close())
}

globalThis.addEventListener('beforeunload', event => {
  if (!isDirty() && !hasUnappliedDrafts()) return
  event.preventDefault()
  event.returnValue = ''
})
document.addEventListener('selectionchange', () => {
  const selection = globalThis.getSelection()
  const node = selection?.anchorNode
  const editable = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest?.('[data-rich-inline]')
  if (editable) {
    rememberRichSelection(editable)
    updateRichToolbar(editable)
  }
})
globalThis.addEventListener('keydown', event => {
  const key = event.key.toLowerCase()
  const editable = event.target.closest?.('[data-rich-inline]')
  const nativeEditing = event.target.closest?.('input, textarea, [contenteditable="true"]')
  const insideDialog = Boolean(event.target.closest?.('dialog[open]'))
  if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(key) && !nativeEditing && !insideDialog) {
    event.preventDefault()
    const direction = key === 'y' || event.shiftKey ? 'redo' : 'undo'
    if (direction === 'undo' ? state.document?.canUndo : state.document?.canRedo) performHistory(direction)
    else showNotice(`There are no applied changes to ${direction}. Unapplied field and rich-text drafts use the browser’s native editing undo while the field is focused.`)
    return
  }
  if (!(event.ctrlKey || event.metaKey)) return
  if (editable && !event.altKey && ['b', 'i', 'k'].includes(key)) {
    event.preventDefault()
    if (key === 'k') openRichLinkDialog(editable)
    else if (formatRichInline(editable, key === 'b' ? 'bold' : 'italic')) {
      const article = editable.closest('.block-editor')
      updateDraftIndicators(article, captureBlockDraft(article, { force: true }))
      updateRichToolbar(editable)
    }
    return
  }
  if (!event.altKey && key === 's') {
    event.preventDefault()
    saveDocument(event.shiftKey)
    return
  }
  if (!event.altKey && key === 'o') {
    event.preventDefault()
    openDocument()
    return
  }
  if (!event.altKey || insideDialog) return
  const article = event.target.closest?.('.block-editor')
  if (key === 'a' && state.document?.editable) {
    event.preventDefault()
    const screen = currentScreen()
    const index = article ? screen.blocks.findIndex(block => block.id === article.dataset.blockId) + 1 : screen?.blocks.length
    openAddBlockDialog({ screenId: screen?.id, index, anchorId: article?.dataset.blockId ?? null, position: article ? 'after' : 'append' })
  } else if (key === 'd' && article) {
    event.preventDefault()
    duplicateBlock(article.dataset.blockId)
  } else if (['arrowup', 'arrowdown'].includes(key) && article) {
    event.preventDefault()
    const blocks = [...byId('block-list').querySelectorAll('.block-editor')]
    const current = blocks.indexOf(article)
    const destination = blocks[Math.max(0, Math.min(blocks.length - 1, current + (key === 'arrowdown' ? 1 : -1)))]
    destination?.focus({ preventScroll: true })
    destination?.scrollIntoView({ block: 'nearest' })
  } else if (['pageup', 'pagedown'].includes(key) && state.document) {
    const screens = state.document.screens
    const current = screens.findIndex(screen => screen.id === currentScreen()?.id)
    const destination = screens[Math.max(0, Math.min(screens.length - 1, current + (key === 'pagedown' ? 1 : -1)))]
    if (destination && destination.id !== currentScreen()?.id) {
      event.preventDefault()
      selectScreen(destination.id)
    }
  }
})

render()

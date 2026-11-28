import { randomUUID } from 'node:crypto'
import { sha256 } from '../../keys.js'
import { compileValidatedBerryMark } from '../../compiler.js'
import {
  createBerryMarkDocument,
  openBerryMarkDocument
} from '../document-engine.js'
import { editorRichTextMatches, projectEditorRichText, serializeEditorRichText } from '../rich-text.js'

const OPERATIONS = new Set([
  'metadata.set',
  'metadata.delete',
  'screen.add',
  'screen.update',
  'screen.move',
  'screen.remove',
  'block.add',
  'block.duplicate',
  'block.update',
  'block.move',
  'block.remove',
  'nested.add',
  'nested.update',
  'nested.move',
  'nested.remove',
  'richText.update',
  'richText.repairHeader'
])
const HISTORY_LIMIT = 100

export class StudioRequestError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'StudioRequestError'
    this.code = code
    this.status = status
  }
}

function cleanFilename(value) {
  if (typeof value !== 'string') return 'untitled.berry.md'
  const cleaned = value.replace(/[\\/\u0000-\u001F\u007F]/g, '_').trim()
  return (cleaned || 'untitled.berry.md').slice(0, 240)
}

function requiredString(value, name, { allowEmpty = true } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) {
    throw new StudioRequestError('BM_STUDIO_REQUEST_VALUE', `${name} must be ${allowEmpty ? 'a string' : 'a nonempty string'}`)
  }
  return value
}

function requiredObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new StudioRequestError('BM_STUDIO_REQUEST_PAYLOAD', `${name} must be an object`)
  }
  return value
}

function optionalIndex(value) {
  if (value === undefined) return undefined
  if (!Number.isInteger(value) || value < 0) {
    throw new StudioRequestError('BM_STUDIO_REQUEST_INDEX', 'Destination index must be a nonnegative integer')
  }
  return value
}

function checkpoint(document) {
  return { source: document.serialize(), reviewState: document.serializeReviewState() }
}

function targetDigest(document, id) {
  for (const screen of document.listScreens()) {
    for (const block of screen.blocks) {
      if (block.id === id) return sha256(JSON.stringify(block))
      for (const key of ['cards', 'steps', 'choices', 'scriptures']) {
        for (const nested of block[key] ?? []) {
          if (nested.id === id) return sha256(JSON.stringify(nested))
        }
      }
    }
  }
  return null
}

function snapshot(session) {
  const { document, id, revision } = session
  const screens = document.listScreens()
  const targets = {}
  const richText = {}
  for (const screen of screens) {
    for (const block of screen.blocks) {
      targets[block.id] = sha256(JSON.stringify(block))
      for (const key of ['cards', 'steps', 'choices', 'scriptures']) {
        for (const nested of block[key] ?? []) targets[nested.id] = sha256(JSON.stringify(nested))
      }
      if (block.type === 'CB1') richText[`${block.id}:body`] = projectEditorRichText(block.text)
      if (block.type === 'CB8') richText[`${block.id}:body`] = projectEditorRichText(block.body)
      if (block.type === 'CB4') {
        richText[`${block.id}:left`] = projectEditorRichText(block.left?.body ?? '')
        richText[`${block.id}:right`] = projectEditorRichText(block.right?.body ?? '')
      }
    }
  }
  return {
    id,
    revision,
    filename: document.filename,
    status: document.status,
    editable: document.editable,
    dirty: document.dirty,
    eol: document.eol,
    sourceSha256: sha256(document.serialize()),
    metadata: document.getMetadata(),
    screens,
    targets,
    richText,
    canUndo: session.undo.length > 0,
    canRedo: session.redo.length > 0,
    diagnostics: document.diagnostics,
    reviewDiagnostics: document.reviewDiagnostics
  }
}

function richRegionSource(block, section) {
  if (block?.type === 'CB1') return block.text
  if (block?.type === 'CB8') return block.body
  if (block?.type === 'CB4') return block[section]?.body
  return null
}

export class StudioDocumentSessions {
  #sessions = new Map()

  create({ source, filename, reviewState } = {}) {
    requiredString(source, 'Document source')
    try {
      const document = openBerryMarkDocument(source, {
        filename: cleanFilename(filename),
        reviewState
      })
      return this.#add(document)
    } catch (error) {
      if (typeof error?.code === 'string') throw new StudioRequestError(error.code, error.message, 422)
      throw error
    }
  }

  createNew({ filename } = {}) {
    const document = createBerryMarkDocument({
      filename: cleanFilename(filename),
      metadata: { berrymark: '0.1', challenge: { title: '' } }
    })
    return this.#add(document)
  }

  #add(document) {
    const session = { id: randomUUID(), document, revision: 0, undo: [], redo: [] }
    this.#sessions.set(session.id, session)
    return snapshot(session)
  }

  #get(id) {
    const session = this.#sessions.get(id)
    if (!session) throw new StudioRequestError('BM_STUDIO_SESSION_NOT_FOUND', 'This document session is no longer available; reopen the manuscript', 404)
    return session
  }

  get(id) {
    return snapshot(this.#get(id))
  }

  serialize(id, expectedRevision) {
    const session = this.#get(id)
    if (expectedRevision !== undefined) this.#assertRevision(session, expectedRevision)
    const { document, revision } = session
    const source = document.serialize()
    return {
      id,
      revision,
      filename: document.filename,
      source,
      sourceSha256: sha256(source),
      reviewState: document.serializeReviewState(),
      diagnostics: document.diagnostics
    }
  }

  compile(id, expectedRevision) {
    const session = this.#get(id)
    this.#assertRevision(session, expectedRevision)
    const source = session.document.serialize()
    return {
      id: session.id,
      revision: session.revision,
      sourceSha256: sha256(source),
      ...compileValidatedBerryMark(session.document.validate(), { source })
    }
  }

  #assertRevision(session, expectedRevision) {
    if (!Number.isInteger(expectedRevision) || expectedRevision !== session.revision) {
      throw new StudioRequestError('BM_STUDIO_REVISION_CONFLICT', 'The document changed in another request; refresh before editing again', 409)
    }
  }

  #record(session, before) {
    session.undo.push(before)
    if (session.undo.length > HISTORY_LIMIT) session.undo.shift()
    session.redo = []
  }

  mutate(id, expectedRevision, request = {}) {
    const session = this.#get(id)
    this.#assertRevision(session, expectedRevision)
    if (request?.operation === 'history.undo' || request?.operation === 'history.redo') {
      return this.#restoreHistory(session, request.operation === 'history.undo' ? 'undo' : 'redo')
    }
    const beforeSource = session.document.serialize()
    const before = checkpoint(session.document)
    if (request && Object.hasOwn(request, 'operations')) {
      const { operations } = request
      if (!Array.isArray(operations) || operations.length === 0 || operations.length > 1000 ||
          Object.hasOwn(request, 'operation') || Object.hasOwn(request, 'payload')) {
        throw new StudioRequestError('BM_STUDIO_REQUEST_OPERATIONS', 'Supply a bounded nonempty array of operations without a separate operation or payload')
      }
      for (const operation of operations) {
        if (operation && typeof operation === 'object' && operation.payload && typeof operation.payload === 'object' && !Array.isArray(operation.payload)) {
          this.#assertTarget(session.document, operation.payload)
        }
      }
      const working = session.document.fork()
      const results = operations.map(operation => this.#runOperation(working, operation, false))
      if (working.serialize() !== beforeSource) {
        this.#record(session, before)
        session.document = working
        session.revision += 1
      }
      return { ...snapshot(session), results }
    }

    // Rich edits verify the manuscript projection after the engine writes it.
    // Give a standalone rich update the same rollback boundary as a group.
    const working = request?.operation === 'richText.update' ? session.document.fork() : session.document
    const result = this.#runOperation(working, request)
    if (working.serialize() !== beforeSource) {
      this.#record(session, before)
      session.document = working
      session.revision += 1
    }
    return { ...snapshot(session), result: result ?? null }
  }

  #restoreHistory(session, direction) {
    const from = session[direction]
    const to = direction === 'undo' ? session.redo : session.undo
    if (!from.length) throw new StudioRequestError('BM_STUDIO_HISTORY_EMPTY', `There is nothing to ${direction}`, 409)
    const destination = from.at(-1)
    const current = checkpoint(session.document)
    const working = session.document.fork()
    working.restoreCheckpoint(destination.source, destination.reviewState)
    from.pop()
    to.push(current)
    session.document = working
    session.revision += 1
    return { ...snapshot(session), result: direction }
  }

  #runOperation(document, request, checkTarget = true) {
    if (!request || typeof request !== 'object' || Array.isArray(request) || !OPERATIONS.has(request.operation)) {
      throw new StudioRequestError('BM_STUDIO_OPERATION_UNSUPPORTED', 'The requested editing operation is not supported')
    }
    const payload = request.payload
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new StudioRequestError('BM_STUDIO_REQUEST_PAYLOAD', 'An operation payload object is required')
    }
    try {
      if (checkTarget) this.#assertTarget(document, payload)
      return this.#apply(document, request.operation, payload) ?? null
    } catch (error) {
      if (error instanceof StudioRequestError) {
        if (error.status !== 400) throw error
        throw new StudioRequestError(error.code, error.message, 422)
      }
      if (error?.code && typeof error.code === 'string') {
        throw new StudioRequestError(error.code, error.message, error.code === 'BM_STUDIO_READ_ONLY' ? 409 : 422)
      }
      throw error
    }
  }

  #assertTarget(document, payload) {
    if (payload.expectedTargetDigest === undefined) return
    const id = payload.id ?? payload.blockId ?? payload.reference
    requiredString(id, 'Target ID', { allowEmpty: false })
    requiredString(payload.expectedTargetDigest, 'Expected target digest', { allowEmpty: false })
    if (targetDigest(document, id) !== payload.expectedTargetDigest) {
      throw new StudioRequestError('BM_STUDIO_TARGET_CONFLICT', 'This Content Block changed after your draft was opened. Review the current value before applying your draft.', 409)
    }
  }

  #apply(document, operation, payload) {
    switch (operation) {
      case 'metadata.set':
        requiredString(payload.path, 'Metadata path', { allowEmpty: false })
        if (!Object.hasOwn(payload, 'value')) throw new StudioRequestError('BM_STUDIO_REQUEST_VALUE', 'A metadata value is required')
        document.setMetadata(payload.path, payload.value)
        return null
      case 'metadata.delete':
        requiredString(payload.path, 'Metadata path', { allowEmpty: false })
        document.deleteMetadata(payload.path)
        return null
      case 'screen.add': {
        const label = payload.label === null ? null : requiredString(payload.label, 'Screen label')
        const heading = payload.heading === null ? null : requiredString(payload.heading, 'Screen heading')
        const idHint = [label, heading].find(value => typeof value === 'string' && value.trim())
        if (!idHint) throw new StudioRequestError('BM_STUDIO_ID_HINT_REQUIRED', 'Enter a screen label or heading so Studio can create a stable semantic ID')
        return document.addScreen({ idHint, label, heading, blocks: [] }, optionalIndex(payload.index))
      }
      case 'screen.update': {
        requiredString(payload.id, 'Screen ID', { allowEmpty: false })
        const changes = {}
        for (const key of ['label', 'heading']) {
          if (!Object.hasOwn(payload, key)) continue
          changes[key] = payload[key] === null ? null : requiredString(payload[key], `Screen ${key}`)
        }
        if (!Object.keys(changes).length) throw new StudioRequestError('BM_STUDIO_REQUEST_VALUE', 'No screen changes were supplied')
        document.updateScreen(payload.id, changes)
        return null
      }
      case 'screen.move':
        requiredString(payload.id, 'Screen ID', { allowEmpty: false })
        document.moveScreen(payload.id, optionalIndex(payload.index))
        return null
      case 'screen.remove':
        requiredString(payload.id, 'Screen ID', { allowEmpty: false })
        document.removeScreen(payload.id)
        return null
      case 'block.add': {
        requiredString(payload.screenId, 'Screen ID', { allowEmpty: false })
        const spec = { ...requiredObject(payload.spec, 'Content Block specification') }
        delete spec.id
        return document.addBlock(payload.screenId, spec, optionalIndex(payload.index))
      }
      case 'block.duplicate':
        requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
        return document.duplicateBlock(payload.id)
      case 'block.update':
        requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
        document.updateBlock(payload.id, requiredObject(payload.changes, 'Content Block changes'))
        return null
      case 'block.move':
        requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
        requiredString(payload.destinationScreenId, 'Destination screen ID', { allowEmpty: false })
        document.moveBlock(payload.id, payload.destinationScreenId, optionalIndex(payload.index))
        return null
      case 'block.remove':
        requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
        document.removeBlock(payload.id)
        return null
      case 'nested.add': {
        requiredString(payload.blockId, 'Parent Content Block ID', { allowEmpty: false })
        const spec = { ...requiredObject(payload.spec, 'Nested item specification') }
        delete spec.id
        return document.addNested(payload.blockId, spec, optionalIndex(payload.index))
      }
      case 'nested.update':
        requiredString(payload.blockId, 'Parent Content Block ID', { allowEmpty: false })
        requiredString(payload.reference, 'Nested item ID', { allowEmpty: false })
        document.updateNested(payload.blockId, payload.reference, requiredObject(payload.changes, 'Nested item changes'))
        return null
      case 'nested.move':
        requiredString(payload.blockId, 'Parent Content Block ID', { allowEmpty: false })
        requiredString(payload.reference, 'Nested item ID', { allowEmpty: false })
        document.moveNested(payload.blockId, payload.reference, optionalIndex(payload.index))
        return null
      case 'nested.remove':
        requiredString(payload.blockId, 'Parent Content Block ID', { allowEmpty: false })
        requiredString(payload.reference, 'Nested item ID', { allowEmpty: false })
        document.removeNested(payload.blockId, payload.reference)
        return null
      case 'richText.update':
        return this.#updateRichText(document, payload)
      case 'richText.repairHeader':
        requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
        if (payload.section !== undefined && !['left', 'right'].includes(payload.section)) {
          throw new StudioRequestError('BM_STUDIO_REQUEST_VALUE', 'Rich header section must be left or right')
        }
        document.repairRichHeader(payload.id, payload.section?.toUpperCase() ?? null)
        return null
      default:
        throw new StudioRequestError('BM_STUDIO_OPERATION_UNSUPPORTED', 'The requested editing operation is not supported')
    }
  }

  #updateRichText(document, payload) {
    requiredString(payload.id, 'Content Block ID', { allowEmpty: false })
    const section = payload.section ?? 'body'
    if (!['body', 'left', 'right'].includes(section)) throw new StudioRequestError('BM_STUDIO_REQUEST_VALUE', 'Unknown rich-text region')
    const block = document.getBlock(payload.id)
    if (!block) throw new StudioRequestError('BM_STUDIO_TARGET_NOT_FOUND', 'The rich-text Content Block no longer exists', 409)
    const currentSource = richRegionSource(block, section)
    if (typeof currentSource !== 'string') throw new StudioRequestError('BM_STUDIO_RICH_REGION_UNSUPPORTED', 'This Content Block does not contain the requested rich-text region', 422)
    const projection = projectEditorRichText(currentSource)
    if (!projection.editable) throw new StudioRequestError('BM_STUDIO_RICH_REGION_UNSUPPORTED', 'This region contains comments or unsupported formatting and remains read-only', 409)
    const model = requiredObject(payload.model, 'Rich-text model')
    let source
    try {
      if (editorRichTextMatches(projection, model)) return null
      source = serializeEditorRichText(model)
    } catch (error) {
      throw new StudioRequestError('BM_STUDIO_RICH_TEXT_INVALID', error.message, 422)
    }
    if (block.type === 'CB4') document.updateNested(block.id, section.toUpperCase(), { body: source })
    else document.updateBlock(block.id, { body: source })
    const stored = projectEditorRichText(richRegionSource(document.getBlock(block.id), section))
    if (!editorRichTextMatches(stored, model)) {
      throw new StudioRequestError('BM_STUDIO_RICH_TEXT_INVALID', 'This rich-text edit cannot be represented in the manuscript without changing its text, formatting, or structure. Revise the draft and try again.', 422)
    }
    return null
  }
}

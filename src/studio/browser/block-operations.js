export const BLOCK_TYPES = [
  ['CB1', 'Teaching Text', 'Rich teaching prose with graphical paragraphs and inline formatting.'],
  ['CB2', 'Scripture', 'A Scripture reference and its author-supplied text/rights assertions.'],
  ['CB3', 'Key Statement', 'A concise plain-text statement with an optional label.'],
  ['CB4', 'Comparison', 'Left and right rich-text sides with an optional plain-text footer.'],
  ['CB5', 'Visual Cards', 'An ordered collection of titled cards.'],
  ['CB6', 'Connected Sequence', 'An ordered sequence of steps with optional cycle settings.'],
  ['CB7', 'Reflection', 'A question with zero or at least two optional choices.'],
  ['CB8', 'Deeper Study', 'Optional rich study text with nested Scripture references.'],
  ['CB9', 'Prayer', 'Plain-text prayer paragraphs; Markdown markers remain literal.']
]

export const BLOCK_NAMES = Object.fromEntries(BLOCK_TYPES.map(([type, name]) => [type, name]))

export const FIELD_SCHEMAS = {
  CB2: ['Reference', 'Translation', 'Text Status', 'Passage', 'Usage Rights Confirmed', 'Practice Status'],
  SCRIPTURE: ['Reference', 'Translation', 'Text Status', 'Passage', 'Usage Rights Confirmed', 'Practice Status'],
  CB3: ['Text', 'Label'],
  CARD: ['Title', 'Body'],
  STEP: ['Title', 'Body'],
  CHOICE: ['Label', 'Prompt'],
  CB6: ['Cycle', 'Return Caption', 'Conclusion'],
  CB7: ['Question', 'Closing']
}

export function creationSpec(type) {
  const specs = {
    CB1: { type: 'CB1', idHint: 'Teaching text draft', body: '' },
    CB2: { type: 'CB2', idHint: 'Scripture', fields: {} },
    CB3: { type: 'CB3', idHint: 'Key statement', fields: {} },
    CB4: { type: 'CB4', idHint: 'Comparison', left: { title: '', body: '' }, right: { title: '', body: '' } },
    CB5: { type: 'CB5', idHint: 'Cards', cards: [{ type: 'CARD', idHint: 'Card draft', fields: { Title: '' } }] },
    CB6: {
      type: 'CB6', idHint: 'Step-by-step sequence', fields: {},
      steps: [
        { type: 'STEP', idHint: 'First step', fields: { Title: '', Body: '' } },
        { type: 'STEP', idHint: 'Second step', fields: { Title: '', Body: '' } }
      ]
    },
    CB7: { type: 'CB7', idHint: 'Reflection', fields: {}, choices: [] },
    CB8: { type: 'CB8', idHint: 'Optional deeper study', title: '', body: '', scriptures: [] },
    CB9: { type: 'CB9', idHint: 'Prayer', body: '' }
  }
  const spec = specs[type]
  if (!spec) throw new Error('Unsupported Content Block type')
  return structuredClone(spec)
}

export function normalizedFields(kind, fields = {}) {
  return Object.fromEntries((FIELD_SCHEMAS[kind] ?? []).map(name => [name, fields[name] ?? null]))
}

function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function fieldChanges(kind, before, after) {
  const prior = normalizedFields(kind, before)
  const following = normalizedFields(kind, after)
  const fields = {}
  for (const name of FIELD_SCHEMAS[kind] ?? []) {
    if (!same(prior[name], following[name])) fields[name] = following[name]
  }
  return Object.keys(fields).length ? fields : null
}

function nestedSpec(item, kind) {
  const fields = normalizedFields(kind, item.fields)
  const meaningful = fields.Title || fields.Label || fields.Reference || fields.Prompt || fields.Text
  return {
    type: kind,
    idHint: meaningful || `${kind.toLowerCase()} draft`,
    fields
  }
}

export function buildBlockOperations(block, data, expectedTargetDigest) {
  if (!block?.id || !expectedTargetDigest) throw new Error('A stable block target and digest are required')
  const operations = []
  const operation = (name, payload) => operations.push({
    operation: name,
    payload: { ...payload, expectedTargetDigest }
  })
  const updateFields = (kind, before, after, target = null) => {
    const fields = fieldChanges(kind, before, after)
    if (!fields) return
    if (target) operation('nested.update', { blockId: block.id, reference: target, changes: { fields } })
    else operation('block.update', { id: block.id, changes: { fields } })
  }
  const richUpdate = (region, model) => {
    if (model) operation('richText.update', { id: block.id, section: region, model: { blocks: model } })
  }
  const nestedCollection = (key, kind) => {
    const before = block[key] ?? []
    const after = data[key] ?? []
    const retained = new Set(after.map(item => item.id).filter(Boolean))
    for (const item of before) {
      if (!retained.has(item.id)) operation('nested.remove', { blockId: block.id, reference: item.id })
    }
    const order = before.map(item => item.id).filter(id => retained.has(id))
    after.forEach((item, index) => {
      if (!item.id) {
        operation('nested.add', { blockId: block.id, index, spec: nestedSpec(item, kind) })
        order.splice(index, 0, item.draftKey)
        return
      }
      const currentIndex = order.indexOf(item.id)
      if (currentIndex < 0) throw new Error('An existing nested item is missing from the current block')
      if (currentIndex !== index) {
        operation('nested.move', { blockId: block.id, reference: item.id, index })
        order.splice(currentIndex, 1)
        order.splice(index, 0, item.id)
      }
      const previous = before.find(candidate => candidate.id === item.id)
      updateFields(kind, previous?.fields, item.fields, item.id)
    })
  }

  if (block.type === 'CB1') richUpdate('body', data.rich?.body)
  else if (block.type === 'CB2' || block.type === 'CB3') updateFields(block.type, block.fields, data.fields)
  else if (block.type === 'CB4') {
    for (const section of ['left', 'right']) {
      const reference = section.toUpperCase()
      const before = block[section]
      const after = data[section]
      if (before && !after) {
        operation('nested.remove', { blockId: block.id, reference })
      } else if (!before && after) {
        operation('nested.add', { blockId: block.id, spec: { type: reference, title: after.title ?? '', body: '' } })
        richUpdate(section, data.rich?.[section])
      } else if (before && after) {
        if ((before.title ?? '') !== (after.title ?? '')) {
          operation('block.update', { id: block.id, changes: { [section]: { title: after.title ?? '' } } })
        }
        richUpdate(section, data.rich?.[section])
      }
    }
    if ((block.footer ?? null) !== (data.footer ?? null)) {
      if (block.footer !== null && block.footer !== undefined && data.footer === null) {
        operation('nested.remove', { blockId: block.id, reference: 'FOOTER' })
      } else if ((block.footer === null || block.footer === undefined) && data.footer !== null) {
        operation('nested.add', { blockId: block.id, spec: { type: 'FOOTER', text: data.footer ?? '' } })
      } else {
        operation('block.update', { id: block.id, changes: { footer: data.footer ?? '' } })
      }
    }
  } else if (block.type === 'CB5') nestedCollection('cards', 'CARD')
  else if (block.type === 'CB6') {
    updateFields('CB6', block.fields, data.fields)
    nestedCollection('steps', 'STEP')
  } else if (block.type === 'CB7') {
    updateFields('CB7', block.fields, data.fields)
    nestedCollection('choices', 'CHOICE')
  } else if (block.type === 'CB8') {
    if ((block.title ?? '') !== (data.title ?? '')) {
      operation('block.update', { id: block.id, changes: { title: data.title ?? '' } })
    }
    richUpdate('body', data.rich?.body)
    nestedCollection('scriptures', 'SCRIPTURE')
  } else if (block.type === 'CB9') {
    if (block.text !== data.text) operation('block.update', { id: block.id, changes: { text: data.text ?? '' } })
  }
  if (operations.length > 1000) throw new Error('This block draft exceeds the 1000-operation transaction limit; apply smaller edits')
  return operations
}

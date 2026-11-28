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

export function sameEditorValue(left, right) {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
      Array.isArray(left) !== Array.isArray(right)) return false
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameEditorValue(left[key], right[key]))
}

function fieldChanges(kind, before, after) {
  const prior = normalizedFields(kind, before)
  const following = normalizedFields(kind, after)
  const fields = {}
  for (const name of FIELD_SCHEMAS[kind] ?? []) {
    if (!sameEditorValue(prior[name], following[name])) fields[name] = following[name]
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
    if (model && !sameEditorValue(block.rich?.[region], model)) {
      operation('richText.update', { id: block.id, section: region, model: { blocks: model } })
    }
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

const NESTED_COLLECTIONS = {
  CB5: ['cards', 'CARD'],
  CB6: ['steps', 'STEP'],
  CB7: ['choices', 'CHOICE'],
  CB8: ['scriptures', 'SCRIPTURE']
}

function nestedKey(item) {
  return item.id ?? `draft:${item.draftKey}`
}

function movedInOrder(key, baseline, reordered) {
  const oldIndex = baseline.indexOf(key)
  const newIndex = reordered.indexOf(key)
  return baseline.some((other, index) => {
    const next = reordered.indexOf(other)
    return next !== -1 && (index < oldIndex) !== (next < newIndex)
  })
}

function insertMissingKeys(order, keys, items) {
  const present = new Set(order)
  const nextAnchors = []
  let next
  for (let index = keys.length - 1; index >= 0; index--) {
    nextAnchors[index] = next
    if (present.has(keys[index])) next = keys[index]
  }

  let previous
  for (const [index, key] of keys.entries()) {
    if (!items.has(key)) continue
    if (!present.has(key)) {
      const nextAnchor = nextAnchors[index]
      let destination = order.length
      if (nextAnchor) destination = previous ? order.indexOf(previous) + 1 : order.indexOf(nextAnchor)
      order.splice(destination, 0, key)
    }
    previous = key
  }
}

function reconcileNested(key, kind, baseline, local, current, choose) {
  const [baseItems, localItems, currentItems] = [baseline, local, current].map(items => new Map(
    items.map(item => [nestedKey(item), item])
  ))
  const [baseKeys, localKeys, currentKeys] = [baseItems, localItems, currentItems].map(items => [...items.keys()])
  const items = new Map(currentItems)
  for (const [id, before] of baseItems) {
    const draft = localItems.get(id)
    const latest = currentItems.get(id)
    if (draft && latest) {
      items.set(id, { ...latest, fields: reconcileFields(kind, before.fields, draft.fields, latest.fields, [key, id], choose) })
    } else if (!draft && latest) {
      const reordered = movedInOrder(id, baseKeys, currentKeys)
      const unchanged = sameEditorValue(before.fields, latest.fields) && !reordered
      if (unchanged || choose([key, id, 'removal'], before.fields, undefined, latest.fields, { force: reordered }) === undefined) {
        items.delete(id)
      }
    } else if (draft && !latest) {
      // Engine operations cannot restore a deleted item under its original ID.
      const reordered = movedInOrder(id, baseKeys, localKeys)
      choose([key, id, 'removed from current block'], before.fields, draft.fields, undefined, {
        canKeepDraft: false, force: reordered
      })
    }
  }
  for (const [id, item] of localItems) {
    if (!baseItems.has(id) && !item.id) items.set(id, item)
  }

  // Resolve the relative order of retained IDs separately from additions and
  // removals, so a concurrent addition does not mask an intentional reorder.
  const shared = id => baseItems.has(id) && localItems.has(id) && currentItems.has(id)
  const order = [...choose([key, 'order'], baseKeys.filter(shared), localKeys.filter(shared), currentKeys.filter(shared))]
  insertMissingKeys(order, currentKeys, items)
  insertMissingKeys(order, localKeys, items)
  return order.map(id => items.get(id))
}

function reconcileFields(kind, baseline, local, current, path, choose) {
  return Object.fromEntries(FIELD_SCHEMAS[kind].map(field => [
    field, choose([...path, field], baseline?.[field] ?? null, local?.[field] ?? null, current?.[field] ?? null)
  ]))
}

export function reconcileBlockDraft(baseline, local, current, resolutions = new Map()) {
  const data = structuredClone(current)
  const conflicts = []
  function choose(path, before, draft, latest, { canKeepDraft = true, force = false } = {}) {
    if (!force && sameEditorValue(draft, before)) return latest
    if (sameEditorValue(draft, latest)) return latest
    if (!force && canKeepDraft && sameEditorValue(latest, before)) return draft
    const key = JSON.stringify(path)
    const selection = resolutions.get(key)
    if (selection === 'current') return latest
    if (selection === 'draft' && canKeepDraft) return draft
    conflicts.push({ key, label: path.join(' · '), draft, current: latest, canKeepDraft })
    return latest
  }

  const { type } = current
  if (FIELD_SCHEMAS[type]) {
    data.fields = reconcileFields(type, baseline.fields, local.fields, current.fields, [], choose)
  }
  const collection = NESTED_COLLECTIONS[type]
  if (collection) {
    const [key, kind] = collection
    data[key] = reconcileNested(key, kind, baseline[key], local[key], current[key], choose)
  }

  function rich(region) {
    const result = choose([region, 'rich text'], baseline.rich[region], local.rich[region], current.rich[region], {
      canKeepDraft: current.rich[region] !== undefined
    })
    if (result !== undefined) data.rich[region] = result
  }

  if (type === 'CB1' || type === 'CB8') rich('body')
  if (type === 'CB8') data.title = choose(['Title'], baseline.title, local.title, current.title)
  if (type === 'CB9') data.text = choose(['Prayer text'], baseline.text, local.text, current.text)

  if (type === 'CB4') {
    data.footer = choose(['Footer'], baseline.footer, local.footer, current.footer)
    for (const side of ['left', 'right']) {
      if (baseline[side] && local[side] && current[side]) {
        data[side].title = choose([side, 'Title'], baseline[side].title, local[side].title, current[side].title)
        rich(side)
        continue
      }
      function section(editor) {
        if (!editor[side]) return null
        const model = editor.rich[side]
        return { title: editor[side].title, ...(model ? { rich: model } : { source: editor[side].body }) }
      }
      const before = section(baseline)
      const draft = section(local)
      const latest = section(current)
      const result = choose([side, 'section'], before, draft, latest, {
        canKeepDraft: !draft || (Boolean(draft.rich) && (!latest || Boolean(latest.rich)))
      })
      if (result === latest) continue
      data[side] = local[side]
      if (result?.rich !== undefined) data.rich[side] = result.rich
      else delete data.rich[side]
      delete data.richReasons[side]
    }
  }
  return { data, conflicts }
}

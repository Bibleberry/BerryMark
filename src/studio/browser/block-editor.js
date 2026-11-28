import { BLOCK_NAMES, BLOCK_TYPES, FIELD_SCHEMAS, normalizedFields } from './block-operations.js'

const clone = value => structuredClone(value)
const capturedFieldValues = new WeakMap()
const emptyRich = () => [{ type: 'paragraph', inlines: [] }]

function element(tag, { className, text, dataset, attributes } = {}) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined && text !== null) node.textContent = String(text)
  for (const [key, value] of Object.entries(dataset ?? {})) node.dataset[key] = value
  for (const [key, value] of Object.entries(attributes ?? {})) node.setAttribute(key, value)
  return node
}

function button(label, action, { className = 'button button-small', dataset = {}, disabled = false, ariaLabel = label } = {}) {
  const control = element('button', { className, text: label, dataset: { ...dataset, editorAction: action } })
  control.type = 'button'
  control.disabled = disabled
  control.setAttribute('aria-label', ariaLabel)
  return control
}

function setPath(target, path, value) {
  const parts = path.split('.')
  let current = target
  for (const part of parts.slice(0, -1)) current = current[part] ??= {}
  current[parts.at(-1)] = value
}

function field(label, path, value, {
  disabled = false,
  multiline = false,
  optional = false,
  options = null,
  boolean = false,
  description = '',
  focusKey = path
} = {}) {
  const wrapper = element('div', { className: 'field-group editor-field' })
  const labelNode = element('label')
  const caption = element('span', { text: label })
  const note = element('span', {
    className: optional ? 'optional-note' : 'required-note',
    text: optional ? 'Optional' : 'Required for completion'
  })
  caption.append(note)
  labelNode.append(caption)
  let presence
  if (optional) {
    presence = element('select', {
      className: 'field-presence',
      dataset: { pathState: path },
      attributes: { 'aria-label': `${label} value state` }
    })
    presence.append(
      element('option', { text: 'Authored value', attributes: { value: 'authored' } }),
      element('option', { text: 'Missing', attributes: { value: 'missing' } })
    )
    presence.value = value === null || value === undefined ? 'missing' : 'authored'
    presence.disabled = disabled
    labelNode.append(presence)
  }
  let control
  if (options) {
    control = element('select', { dataset: { path, valueType: boolean ? 'boolean' : 'string', focusKey } })
    for (const [optionValue, optionLabel] of options) {
      control.append(element('option', { text: optionLabel, attributes: { value: optionValue } }))
    }
    control.value = value === null || value === undefined ? '' : String(value)
  } else if (multiline) {
    control = element('textarea', { dataset: { path, focusKey }, attributes: { rows: '3' } })
    control.value = value ?? ''
  } else {
    control = element('input', { dataset: { path, focusKey }, attributes: { type: 'text', autocomplete: 'off' } })
    control.value = value ?? ''
  }
  control.disabled = disabled || (optional && (value === null || value === undefined))
  control.setAttribute('aria-label', label)
  capturedFieldValues.set(control, { value: control.value, presence: presence?.value })
  labelNode.append(control)
  wrapper.append(labelNode)
  if (description) wrapper.append(element('p', { className: 'field-state', text: description }))
  return wrapper
}

function scriptureFields(fields, disabled) {
  const wrapper = element('div', { className: 'scripture-fields' })
  wrapper.append(
    field('Reference', 'fields.Reference', fields.Reference, { disabled }),
    field('Translation', 'fields.Translation', fields.Translation, { disabled }),
    field('Text status', 'fields.Text Status', fields['Text Status'], {
      disabled,
      options: [['', 'Not supplied'], ['referenceOnly', 'Reference only'], ['provided', 'Provided passage']]
    }),
    field('Passage', 'fields.Passage', fields.Passage, {
      disabled, multiline: true, optional: true,
      description: 'Passage text is author-supplied content, never fetched or invented by Studio.'
    }),
    field('Usage rights confirmed', 'fields.Usage Rights Confirmed', fields['Usage Rights Confirmed'], {
      disabled, boolean: true,
      options: [['', 'Not supplied'], ['false', 'False'], ['true', 'True — author assertion']],
      description: 'This flag records an author assertion; it is not independent license verification.'
    }),
    field('Practice status', 'fields.Practice Status', fields['Practice Status'], {
      disabled,
      options: [['', 'Not supplied'], ['notConfigured', 'Not configured'], ['configured', 'Configured']]
    })
  )
  return wrapper
}

function appendSegment(parent, segment) {
  let container = parent
  if (segment.bold) {
    const strong = document.createElement('strong')
    container.append(strong)
    container = strong
  }
  if (segment.italic) {
    const emphasis = document.createElement('em')
    container.append(emphasis)
    container = emphasis
  }
  if (segment.code) {
    const code = document.createElement('code')
    container.append(code)
    container = code
  }
  const lines = String(segment.text ?? '').split('\n')
  lines.forEach((line, index) => {
    if (index) container.append(document.createElement('br'))
    container.append(document.createTextNode(line))
  })
}

function appendInlines(parent, inlines) {
  let link
  for (const segment of inlines) {
    if (segment.link !== link?.getAttribute('href')) {
      link = segment.link ? element('a', { attributes: { href: segment.link } }) : undefined
      if (link) parent.append(link)
    }
    appendSegment(link ?? parent, segment)
  }
}

function richRegion(block, data, region, label, disabled) {
  const source = region === 'body' ? block.body ?? block.text : block[region]?.body
  const model = data.rich?.[region]
  const wrapper = element('section', { className: 'rich-region', dataset: { richRegion: region } })
  wrapper.append(element('h3', { className: 'editor-subheading', text: label }))
  if (!model) {
    wrapper.classList.add('rich-readonly')
    wrapper.append(
      element('p', { className: 'form-note', text: `Read-only rich text · ${data.richReasons?.[region] ?? 'Unsupported formatting'}` }),
      element('pre', { className: 'readonly-rich-source', text: source || 'Not supplied' })
    )
    return wrapper
  }
  model.forEach((richBlock, index) => {
    const row = element('div', { className: 'rich-block', dataset: { richBlockIndex: index } })
    const controls = element('div', { className: 'rich-block-controls' })
    const type = element('select', {
      dataset: { richBlockType: '', focusKey: `rich-type:${region}:${index}` },
      attributes: { 'aria-label': `${label} block ${index + 1} type` }
    })
    for (const [value, text] of [['paragraph', 'Paragraph'], ['heading2', 'Heading 2'], ['heading3', 'Heading 3']]) {
      type.append(element('option', { text, attributes: { value } }))
    }
    type.value = richBlock.type === 'heading' ? `heading${richBlock.level}` : 'paragraph'
    type.disabled = disabled
    controls.append(type)
    for (const [format, text] of [['bold', 'Bold'], ['italic', 'Italic'], ['code', 'Code'], ['link', 'Link']]) {
      controls.append(button(text, 'rich-format', {
        dataset: { format },
        disabled,
        ariaLabel: `${text} in ${label} block ${index + 1}`
      }))
    }
    controls.append(button('Remove block', 'remove-rich-block', {
      dataset: { index }, disabled: disabled || model.length === 1,
      ariaLabel: `Remove ${label} block ${index + 1}`
    }))
    const inline = element('div', {
      className: `rich-inline ${richBlock.type === 'heading' ? `rich-heading-${richBlock.level}` : ''}`,
      dataset: { richInline: '', focusKey: `rich:${region}:${index}` },
      attributes: {
        contenteditable: disabled ? 'false' : 'true',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': `${label} block ${index + 1}`,
        spellcheck: 'true'
      }
    })
    appendInlines(inline, richBlock.inlines)
    row.append(controls, inline)
    wrapper.append(row)
  })
  wrapper.append(button('Add paragraph', 'add-rich-block', { disabled, dataset: { region } }))
  return wrapper
}

function nestedCollection(block, data, key, kind, label, disabled) {
  const wrapper = element('section', { className: 'nested-editor', dataset: { collection: key } })
  const heading = element('div', { className: 'nested-editor-heading' })
  heading.append(
    element('h3', { className: 'editor-subheading', text: `${label} · ${data[key].length}` }),
    button(`Add ${kind.toLowerCase()}`, 'add-nested', { dataset: { collection: key, kind }, disabled })
  )
  wrapper.append(heading)
  if (!data[key].length) wrapper.append(element('p', { className: 'form-note', text: `No ${label.toLowerCase()} supplied.` }))
  data[key].forEach((item, index) => {
    const nestedKey = item.id ?? item.draftKey
    const itemNode = element('section', {
      className: 'nested-editor-item',
      dataset: { nestedKey, nestedId: item.id ?? '' }
    })
    const itemHeading = element('div', { className: 'nested-item-heading' })
    itemHeading.append(element('h4', { text: `${index + 1}. ${item.id ? `ID ${item.id}` : 'New · not applied'}` }))
    const controls = element('div', { className: 'inline-controls' })
    controls.append(
      button('↑', 'move-nested', { dataset: { index, direction: '-1' }, disabled: disabled || index === 0, ariaLabel: `Move ${label} item ${index + 1} up` }),
      button('↓', 'move-nested', { dataset: { index, direction: '1' }, disabled: disabled || index === data[key].length - 1, ariaLabel: `Move ${label} item ${index + 1} down` }),
      button('Remove', 'remove-nested', { dataset: { index }, disabled, ariaLabel: `Remove ${label} item ${index + 1}` })
    )
    itemHeading.append(controls)
    itemNode.append(itemHeading)
    if (kind === 'SCRIPTURE') itemNode.append(scriptureFields(item.fields, disabled))
    else {
      if (kind === 'CARD') {
        itemNode.append(
          field('Title', 'fields.Title', item.fields.Title, { disabled }),
          field('Body', 'fields.Body', item.fields.Body, { disabled, optional: true, multiline: true })
        )
      } else if (kind === 'STEP') {
        itemNode.append(
          field('Title', 'fields.Title', item.fields.Title, { disabled }),
          field('Body', 'fields.Body', item.fields.Body, { disabled, multiline: true })
        )
      } else if (kind === 'CHOICE') {
        itemNode.append(
          field('Label', 'fields.Label', item.fields.Label, { disabled }),
          field('Prompt', 'fields.Prompt', item.fields.Prompt, { disabled, multiline: true })
        )
      }
    }
    wrapper.append(itemNode)
  })
  return wrapper
}

function comparisonSection(block, data, section, disabled) {
  const wrapper = element('section', { className: 'comparison-editor-section', dataset: { section } })
  const value = data[section]
  const heading = element('div', { className: 'nested-editor-heading' })
  heading.append(element('h3', { className: 'editor-subheading', text: section === 'left' ? 'Left side' : 'Right side' }))
  if (value) heading.append(button(`Remove ${section} side`, 'remove-section', { dataset: { section }, disabled }))
  wrapper.append(heading)
  if (!value) {
    wrapper.append(
      element('p', { className: 'form-note', text: 'This side is missing and the block remains incomplete.' }),
      button(`Add ${section} side`, 'add-section', { dataset: { section }, disabled })
    )
    return wrapper
  }
  wrapper.append(
    field('Title', 'title', value.title ?? '', { disabled }),
    richRegion(block, data, section, `${section} rich body`, disabled)
  )
  return wrapper
}

function editorBody(block, data, disabled) {
  const body = element('div', { className: 'block-editor-body' })
  if (block.type === 'CB1') body.append(richRegion(block, data, 'body', 'Teaching rich text', disabled))
  else if (block.type === 'CB2') body.append(scriptureFields(data.fields, disabled))
  else if (block.type === 'CB3') {
    body.append(
      field('Text', 'fields.Text', data.fields.Text, { disabled, multiline: true }),
      field('Label', 'fields.Label', data.fields.Label, { disabled, optional: true })
    )
  } else if (block.type === 'CB4') {
    body.append(
      comparisonSection(block, data, 'left', disabled),
      comparisonSection(block, data, 'right', disabled),
      field('Footer', 'footer', data.footer, { disabled, optional: true, multiline: true })
    )
  } else if (block.type === 'CB5') body.append(nestedCollection(block, data, 'cards', 'CARD', 'Visual cards', disabled))
  else if (block.type === 'CB6') {
    body.append(
      field('Cycle', 'fields.Cycle', data.fields.Cycle, {
        disabled, boolean: true, options: [['', 'Not supplied'], ['false', 'False'], ['true', 'True']]
      }),
      field('Return caption', 'fields.Return Caption', data.fields['Return Caption'], { disabled, optional: true }),
      nestedCollection(block, data, 'steps', 'STEP', 'Ordered steps', disabled),
      field('Conclusion', 'fields.Conclusion', data.fields.Conclusion, { disabled, optional: true, multiline: true })
    )
  } else if (block.type === 'CB7') {
    body.append(
      field('Question', 'fields.Question', data.fields.Question, { disabled, multiline: true }),
      nestedCollection(block, data, 'choices', 'CHOICE', 'Reflection choices', disabled),
      field('Closing', 'fields.Closing', data.fields.Closing, { disabled, optional: true, multiline: true })
    )
  } else if (block.type === 'CB8') {
    body.append(
      field('Title', 'title', data.title ?? '', { disabled }),
      richRegion(block, data, 'body', 'Study rich text', disabled),
      nestedCollection(block, data, 'scriptures', 'SCRIPTURE', 'Scripture references', disabled)
    )
  } else if (block.type === 'CB9') {
    body.append(field('Prayer paragraphs', 'text', data.text, {
      disabled, multiline: true,
      description: 'Plain text only. Markdown markers remain literal and are not compiled as rich text.'
    }))
  }
  return body
}

export function createEditorData(block, richText = {}) {
  const data = clone(block)
  if (FIELD_SCHEMAS[block.type]) data.fields = normalizedFields(block.type, block.fields)
  data.rich = {}
  data.richReasons = {}
  const regions = block.type === 'CB4' ? ['left', 'right'] : ['CB1', 'CB8'].includes(block.type) ? ['body'] : []
  for (const region of regions) {
    const projection = richText[`${block.id}:${region}`]
    if (projection?.editable) data.rich[region] = clone(projection.blocks)
    else data.richReasons[region] = projection?.reason ?? 'This region is unavailable'
  }
  if (block.type === 'CB4') {
    data.left = block.left ? clone(block.left) : null
    data.right = block.right ? clone(block.right) : null
    data.footer = block.footer ?? null
  }
  for (const [key, kind] of [['cards', 'CARD'], ['steps', 'STEP'], ['choices', 'CHOICE'], ['scriptures', 'SCRIPTURE']]) {
    if (!block[key]) continue
    data[key] = block[key].map(item => ({ ...clone(item), fields: normalizedFields(kind, item.fields) }))
  }
  return data
}

function ownerForControl(data, control) {
  const nested = control.closest('[data-nested-key]')
  if (nested) {
    const collection = nested.closest('[data-collection]')?.dataset.collection
    return data[collection]?.find(item => (item.id ?? item.draftKey) === nested.dataset.nestedKey) ?? null
  }
  const section = control.closest('[data-section]')
  if (section) return data[section.dataset.section]
  return data
}

function mergeSegment(segments, segment) {
  if (!segment.text) return
  const previous = segments.at(-1)
  if (previous && ['bold', 'italic', 'code', 'link'].every(key => previous[key] === segment[key])) previous.text += segment.text
  else segments.push(segment)
}

function readInlines(node, marks = {}, segments = []) {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) mergeSegment(segments, { text: child.data, ...marks })
    else if (child.nodeType !== Node.ELEMENT_NODE) continue
    else if (child.tagName === 'BR') mergeSegment(segments, { text: '\n', ...marks })
    else {
      const next = { ...marks }
      if (['STRONG', 'B'].includes(child.tagName)) next.bold = true
      if (['EM', 'I'].includes(child.tagName)) next.italic = true
      if (child.tagName === 'CODE') next.code = true
      if (child.tagName === 'A') next.link = child.href
      if (['DIV', 'P'].includes(child.tagName) && segments.length && segments.at(-1).text !== '\n') mergeSegment(segments, { text: '\n', ...marks })
      readInlines(child, next, segments)
      if (['DIV', 'P'].includes(child.tagName) && child !== node.lastChild) mergeSegment(segments, { text: '\n', ...marks })
    }
  }
  return segments
}

function readRichRegion(region) {
  const blocks = []
  for (const row of region.querySelectorAll(':scope > .rich-block')) {
    const type = row.querySelector('[data-rich-block-type]').value
    blocks.push({
      type: type === 'paragraph' ? 'paragraph' : 'heading',
      ...(type === 'paragraph' ? {} : { level: Number(type.at(-1)) }),
      inlines: readInlines(row.querySelector('[data-rich-inline]'))
    })
  }
  return blocks
}

export function captureEditorData(article, data, baseline = data) {
  for (const control of article.querySelectorAll('[data-path]')) {
    const owner = ownerForControl(data, control)
    if (!owner) continue
    const presence = control.closest('label').querySelector('[data-path-state]')?.value
    const { value } = control
    const previous = capturedFieldValues.get(control)
    if (previous?.value === value && previous.presence === presence) continue
    capturedFieldValues.set(control, { value, presence })

    const path = control.dataset.path
    const priorOwner = ownerForControl(baseline, control)
    const original = path.split('.').reduce((entry, key) => entry?.[key], priorOwner)
    // Keep parser values for untouched controls, which can display missing or
    // unrecognized values as blank. A Boolean select uses the parser's strings.
    const missing = presence === 'missing' ||
      (value === '' && (control.dataset.valueType === 'boolean' || (!presence && original === null)))
    setPath(owner, path, missing ? null : value)
  }
  for (const region of article.querySelectorAll('[data-rich-region]')) {
    if (data.rich?.[region.dataset.richRegion]) data.rich[region.dataset.richRegion] = readRichRegion(region)
  }
  return data
}

function newNested(kind) {
  return {
    id: null,
    draftKey: `new-${crypto.randomUUID()}`,
    fields: normalizedFields(kind, {})
  }
}

export function applyLocalEditorAction(article, data, control) {
  const action = control.dataset.editorAction
  const region = control.closest('[data-rich-region]')?.dataset.richRegion
  if (action === 'add-rich-block') {
    data.rich[region].push({ type: 'paragraph', inlines: [] })
    return `rich:${region}:${data.rich[region].length - 1}`
  }
  if (action === 'remove-rich-block') {
    const index = Number(control.dataset.index)
    data.rich[region].splice(index, 1)
    return `rich:${region}:${Math.max(0, index - 1)}`
  }
  if (action === 'add-nested') {
    const collection = control.dataset.collection
    const item = newNested(control.dataset.kind)
    data[collection].push(item)
    return `nested:${item.draftKey}:first`
  }
  if (action === 'remove-nested') {
    const collection = control.closest('[data-collection]').dataset.collection
    const index = Number(control.dataset.index)
    data[collection].splice(index, 1)
    return `collection:${collection}`
  }
  if (action === 'move-nested') {
    const collection = control.closest('[data-collection]').dataset.collection
    const index = Number(control.dataset.index)
    const destination = index + Number(control.dataset.direction)
    const [item] = data[collection].splice(index, 1)
    data[collection].splice(destination, 0, item)
    return `nested:${item.id ?? item.draftKey}:first`
  }
  if (action === 'add-section') {
    const section = control.dataset.section
    data[section] = { type: section.toUpperCase(), id: null, title: '', body: '' }
    data.rich[section] = emptyRich()
    delete data.richReasons[section]
    return `section:${section}:title`
  }
  if (action === 'remove-section') {
    const section = control.dataset.section
    data[section] = null
    delete data.rich[section]
    return `block:${data.id}:apply`
  }
  return null
}

export function formatRichSelection(control) {
  const row = control.closest('.rich-block')
  const editable = row?.querySelector('[data-rich-inline]')
  const selection = globalThis.getSelection()
  if (!editable || !selection?.rangeCount || !editable.contains(selection.anchorNode)) return false
  editable.focus()
  const format = control.dataset.format
  if (format === 'bold' || format === 'italic') document.execCommand(format, false)
  else if (format === 'code') {
    const range = selection.getRangeAt(0)
    if (range.collapsed) return false
    const code = document.createElement('code')
    code.append(range.extractContents())
    range.insertNode(code)
    selection.removeAllRanges()
    const next = document.createRange()
    next.selectNodeContents(code)
    selection.addRange(next)
  } else if (format === 'link') {
    const value = globalThis.prompt('Enter an absolute HTTP(S) link URL. Cancel leaves the text unchanged.')
    if (value === null) return false
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only absolute HTTP(S) links are supported')
    document.execCommand('createLink', false, url.href)
  }
  return true
}

function assignNestedFocusKeys(article) {
  for (const nested of article.querySelectorAll('[data-nested-key]')) {
    const key = nested.dataset.nestedKey
    const first = nested.querySelector('[data-path]')
    if (first) first.dataset.focusKey = `nested:${key}:first`
  }
  for (const section of article.querySelectorAll('[data-section]')) {
    const title = section.querySelector('[data-path="title"]')
    if (title) title.dataset.focusKey = `section:${section.dataset.section}:title`
  }
}

function renderConflictChoices(article, draft, disabled) {
  function displayValue(value) {
    if (value === undefined || value === null) return 'Missing'
    if (value === '') return 'Empty'
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  }

  draft.rebaseConflicts.forEach((conflict, index) => {
    const group = element('fieldset', {
      className: 'draft-conflict',
      dataset: index === 0 ? { focusKey: `block:${draft.data.id}:conflict` } : {},
      attributes: { tabindex: '-1' }
    })
    group.append(element('legend', { text: conflict.label }))
    for (const [resolution, label, value] of [
      ['draft', 'Draft value', conflict.draft],
      ['current', 'Current value', conflict.current]
    ]) {
      group.append(
        element('p', { text: label }),
        element('pre', { text: displayValue(value) })
      )
      if (resolution === 'draft' && !conflict.canKeepDraft) continue
      group.append(button(resolution === 'draft' ? 'Keep draft value' : 'Use current value', 'resolve-draft-conflict', {
        dataset: { conflictKey: conflict.key, resolution },
        disabled
      }))
    }
    if (!conflict.canKeepDraft) {
      group.append(element('p', {
        className: 'form-note',
        text: 'The current block no longer supports applying this draft value in place. Copy it before choosing the current value if you need it.'
      }))
    }
    article.append(group)
  })
}

export function renderBlockEditors(container, screen, {
  document: studioDocument,
  drafts = new Map(),
  busy = false
}) {
  container.replaceChildren()
  for (const block of screen?.blocks ?? []) {
    const draft = drafts.get(block.id)
    const data = draft?.data ?? createEditorData(block, studioDocument.richText)
    const disabled = busy || !studioDocument.editable
    const article = element('article', {
      className: 'content-block block-editor',
      dataset: { blockType: block.type, blockId: block.id ?? '', focusKey: `block:${block.id}` },
      attributes: { tabindex: '-1', 'aria-labelledby': `heading-${block.id}` }
    })
    const heading = element('div', { className: 'block-heading' })
    const names = element('div')
    names.append(
      element('h2', { text: BLOCK_NAMES[block.type] ?? block.type, attributes: { id: `heading-${block.id}` } }),
      element('p', { className: 'block-id', text: `Semantic ID · ${block.id}` })
    )
    const controls = element('div', { className: 'block-toolbar' })
    const index = screen.blocks.indexOf(block)
    controls.append(
      button('↑', 'block-up', { dataset: { blockAction: 'up' }, disabled: disabled || index === 0, ariaLabel: `Move ${BLOCK_NAMES[block.type]} up` }),
      button('↓', 'block-down', { dataset: { blockAction: 'down' }, disabled: disabled || index === screen.blocks.length - 1, ariaLabel: `Move ${BLOCK_NAMES[block.type]} down` }),
      button('Remove', 'block-remove', { dataset: { blockAction: 'remove' }, disabled, ariaLabel: `Remove ${BLOCK_NAMES[block.type]} ${block.id}` })
    )
    heading.append(names, controls)
    article.append(heading)

    if (studioDocument.screens.length > 1) {
      const mover = element('div', { className: 'block-screen-mover' })
      const select = element('select', {
        dataset: { blockAction: 'move-to-screen', focusKey: `block:${block.id}:screen` },
        attributes: { 'aria-label': `Move ${BLOCK_NAMES[block.type]} to screen` }
      })
      for (const destination of studioDocument.screens) {
        select.append(element('option', {
          text: destination.id === screen.id ? `Screen · ${destination.label || destination.heading || destination.id}` : `Move to · ${destination.label || destination.heading || destination.id}`,
          attributes: { value: destination.id }
        }))
      }
      select.value = screen.id
      select.disabled = disabled
      mover.append(select)
      article.append(mover)
    }

    article.append(editorBody(block, data, disabled || Boolean(draft?.rebaseConflicts?.length)))
    const applyRow = element('div', { className: 'block-apply-row' })
    const apply = button('Apply block changes', 'apply-block', {
      className: 'button button-secondary',
      dataset: { focusKey: `block:${block.id}:apply` },
      disabled: disabled || Boolean(draft?.conflict)
    })
    applyRow.append(apply)
    const reset = button('Reset unapplied edits', 'reset-draft', { disabled })
    reset.hidden = !draft?.dirty
    applyRow.append(reset)
    if (draft?.conflict) {
      if (!draft.rebaseConflicts?.length) {
        applyRow.append(button('Rebase draft to current block', 'rebase-draft', { disabled }))
      }
      article.dataset.conflict = 'true'
    }
    if (draft?.dirty) article.dataset.draft = 'true'
    article.append(applyRow)
    if (draft?.rebaseConflicts?.length) renderConflictChoices(article, draft, disabled)
    article.append(element('p', {
      className: 'form-note block-draft-note',
      text: draft?.dirty
        ? `Unapplied edits · based on revision ${draft.baseRevision}. Apply commits this block as one atomic group.`
        : 'Edit fields locally, then Apply. Saving the manuscript remains a separate action.'
    }))

    const details = element('details', { className: 'technical-details' })
    details.append(element('summary', { text: 'Current interpreted structure' }))
    const technical = Object.fromEntries(Object.entries(block).filter(([key]) => !['line', 'endLine'].includes(key)))
    details.append(element('pre', { text: JSON.stringify(technical, null, 2) }))
    article.append(details)
    assignNestedFocusKeys(article)
    container.append(article)
  }
}

export { BLOCK_TYPES }

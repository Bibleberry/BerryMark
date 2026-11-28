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
      dataset: { pathState: path, focusKey: `presence:${focusKey}` },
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

function richBlockType(richBlock) {
  if (richBlock.type === 'heading') return `heading${richBlock.level}`
  if (richBlock.type === 'list') return richBlock.ordered ? 'numbered-list' : 'bulleted-list'
  return richBlock.type
}

function richInline(className, dataset, attributes, inlines) {
  const inline = element('div', { className: `rich-inline ${className}`, dataset: { richInline: '', ...dataset }, attributes })
  appendInlines(inline, inlines)
  return inline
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
    const controls = element('div', {
      className: 'rich-block-controls',
      attributes: { role: 'toolbar', 'aria-label': `${label} block ${index + 1} formatting` }
    })
    const type = element('select', {
      dataset: { richBlockType: '', focusKey: `rich-type:${region}:${index}` },
      attributes: { 'aria-label': `${label} block ${index + 1} type` }
    })
    for (const [value, text] of [
      ['paragraph', 'Paragraph'], ['heading2', 'Heading 2'], ['heading3', 'Heading 3'],
      ['blockquote', 'Block quotation'], ['bulleted-list', 'Bulleted list'], ['numbered-list', 'Numbered list']
    ]) type.append(element('option', { text, attributes: { value } }))
    type.value = richBlockType(richBlock)
    type.disabled = disabled
    controls.append(type)
    for (const [format, text, shortcut] of [['bold', 'Bold', 'Ctrl/⌘ B'], ['italic', 'Italic', 'Ctrl/⌘ I'], ['code', 'Code', ''], ['link', 'Link', 'Ctrl/⌘ K']]) {
      const formatButton = button(text, 'rich-format', {
        dataset: { format }, disabled, ariaLabel: `${text} in ${label} block ${index + 1}`
      })
      formatButton.setAttribute('aria-pressed', 'false')
      if (shortcut) formatButton.title = shortcut
      controls.append(formatButton)
    }
    controls.append(button('Remove block', 'remove-rich-block', {
      dataset: { index }, disabled: disabled || model.length === 1,
      ariaLabel: `Remove ${label} block ${index + 1}`
    }))
    row.append(controls)
    if (richBlock.type === 'list') {
      const list = element('div', { className: 'rich-list', dataset: { richList: '' } })
      richBlock.items.forEach((item, itemIndex) => {
        const itemRow = element('div', { className: 'rich-list-item' })
        const marker = element('span', {
          className: 'rich-list-marker', text: richBlock.ordered ? `${itemIndex + 1}.` : '•', attributes: { 'aria-hidden': 'true' }
        })
        const inline = richInline('', {
          focusKey: `rich:${region}:${index}:item:${itemIndex}`,
          listItemIndex: itemIndex
        }, {
          contenteditable: disabled ? 'false' : 'true', role: 'textbox', 'aria-multiline': 'false',
          'aria-label': `${label} block ${index + 1}, item ${itemIndex + 1}`, spellcheck: 'true'
        }, item.inlines)
        const remove = button('Remove item', 'remove-list-item', {
          dataset: { index, itemIndex }, disabled: disabled || richBlock.items.length === 1,
          ariaLabel: `Remove ${label} block ${index + 1} item ${itemIndex + 1}`
        })
        itemRow.append(marker, inline, remove)
        list.append(itemRow)
      })
      row.append(list, button('Add list item', 'add-list-item', { dataset: { index }, disabled }))
    } else {
      row.append(richInline(`${richBlock.type === 'heading' ? `rich-heading-${richBlock.level}` : ''} ${richBlock.type === 'blockquote' ? 'rich-quote' : ''}`, {
        focusKey: `rich:${region}:${index}`
      }, {
        contenteditable: disabled ? 'false' : 'true', role: 'textbox', 'aria-multiline': 'true',
        'aria-label': `${label} block ${index + 1}`, spellcheck: 'true'
      }, richBlock.inlines))
    }
    wrapper.append(row)
  })
  const additions = element('div', { className: 'rich-additions' })
  for (const [type, text] of [['paragraph', 'Add paragraph'], ['blockquote', 'Add quotation'], ['bulleted-list', 'Add bulleted list'], ['numbered-list', 'Add numbered list']]) {
    additions.append(button(text, 'add-rich-block', { disabled, dataset: { region, richType: type } }))
  }
  wrapper.append(additions)
  return wrapper
}

function nestedCollection(block, data, key, kind, label, disabled) {
  const wrapper = element('section', { className: 'nested-editor', dataset: { collection: key } })
  const heading = element('div', { className: 'nested-editor-heading' })
  heading.append(
    element('h3', { className: 'editor-subheading', text: `${label} · ${data[key].length}` }),
    button(`Add ${kind.toLowerCase()}`, 'add-nested', { dataset: { collection: key, kind, focusKey: `collection:${key}` }, disabled })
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
    field('Title', 'title', value.title ?? '', { disabled, focusKey: `section:${section}:title` }),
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
    const editables = [...row.querySelectorAll('[data-rich-inline]')]
    if (type === 'bulleted-list' || type === 'numbered-list') {
      blocks.push({
        type: 'list', ordered: type === 'numbered-list',
        items: editables.map(inline => ({ inlines: readInlines(inline) }))
      })
    } else {
      const inlines = editables.length > 1
        ? editables.flatMap((inline, index) => index ? [{ text: '\n' }, ...readInlines(inline)] : readInlines(inline))
        : readInlines(editables[0])
      blocks.push({
        type: type.startsWith('heading') ? 'heading' : type,
        ...(type.startsWith('heading') ? { level: Number(type.at(-1)) } : {}),
        inlines
      })
    }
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

function joinedListInlines(block) {
  return block.items.flatMap((item, index) => index ? [{ text: '\n' }, ...item.inlines] : item.inlines)
}

export function changeRichBlockType(data, region, index, type) {
  const current = data.rich[region][index]
  const inlines = current.type === 'list' ? joinedListInlines(current) : current.inlines
  if (type === 'bulleted-list' || type === 'numbered-list') {
    data.rich[region][index] = {
      type: 'list', ordered: type === 'numbered-list',
      items: current.type === 'list' ? current.items : [{ inlines }]
    }
    return `rich:${region}:${index}:item:0`
  }
  data.rich[region][index] = type.startsWith('heading')
    ? { type: 'heading', level: Number(type.at(-1)), inlines }
    : { type, inlines }
  return `rich:${region}:${index}`
}

export function applyLocalEditorAction(article, data, control) {
  const action = control.dataset.editorAction
  const region = control.closest('[data-rich-region]')?.dataset.richRegion
  if (action === 'add-rich-block') {
    const type = control.dataset.richType ?? 'paragraph'
    const block = type === 'bulleted-list' || type === 'numbered-list'
      ? { type: 'list', ordered: type === 'numbered-list', items: [{ inlines: [] }] }
      : { type, inlines: [] }
    data.rich[region].push(block)
    const index = data.rich[region].length - 1
    return block.type === 'list' ? `rich:${region}:${index}:item:0` : `rich:${region}:${index}`
  }
  if (action === 'add-list-item') {
    const index = Number(control.dataset.index)
    const items = data.rich[region][index].items
    items.push({ inlines: [] })
    return `rich:${region}:${index}:item:${items.length - 1}`
  }
  if (action === 'remove-list-item') {
    const index = Number(control.dataset.index)
    const itemIndex = Number(control.dataset.itemIndex)
    data.rich[region][index].items.splice(itemIndex, 1)
    return `rich:${region}:${index}:item:${Math.max(0, itemIndex - 1)}`
  }
  if (action === 'remove-rich-block') {
    const index = Number(control.dataset.index)
    data.rich[region].splice(index, 1)
    const destination = Math.max(0, index - 1)
    return data.rich[region][destination].type === 'list'
      ? `rich:${region}:${destination}:item:0`
      : `rich:${region}:${destination}`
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
    return 'apply'
  }
  return null
}

function activeRange(editable) {
  const selection = globalThis.getSelection()
  if (selection?.rangeCount && editable.contains(selection.anchorNode) && editable.contains(selection.focusNode)) {
    return selection.getRangeAt(0)
  }
  const saved = editable.__berryMarkRange
  return saved && editable.contains(saved.startContainer) && editable.contains(saved.endContainer) ? saved : null
}

export function rememberRichSelection(editable) {
  const selection = globalThis.getSelection()
  if (!editable || !selection?.rangeCount || !editable.contains(selection.anchorNode) || !editable.contains(selection.focusNode)) return null
  const range = selection.getRangeAt(0).cloneRange()
  editable.__berryMarkRange = range
  const article = editable.closest('.block-editor')
  if (article) article.__activeRichInline = editable
  return range
}

function restoreRichRange(editable, range = activeRange(editable)) {
  if (!range) return null
  const restored = range.cloneRange()
  editable.focus({ preventScroll: true })
  const selection = globalThis.getSelection()
  selection.removeAllRanges()
  selection.addRange(restored)
  rememberRichSelection(editable)
  return selection.getRangeAt(0)
}

function linkAncestor(node, editable) {
  const anchor = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('a')
  return anchor && editable.contains(anchor) ? anchor : null
}

export function prepareRichLink(editable) {
  let range = rememberRichSelection(editable) ?? activeRange(editable)
  if (!range) return null
  const anchor = linkAncestor(range.startContainer, editable)
  if (anchor) {
    range = document.createRange()
    range.selectNodeContents(anchor)
    const selection = globalThis.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    rememberRichSelection(editable)
  }
  return { href: anchor?.getAttribute('href') ?? '', existing: Boolean(anchor), canSubmit: Boolean(anchor || !range.collapsed) }
}

export function applyRichLink(editable, value, remove = false) {
  const range = restoreRichRange(editable)
  if (!range) return false
  const anchor = linkAncestor(range.startContainer, editable)
  if (remove) {
    if (!anchor) return false
    const selection = globalThis.getSelection()
    const contents = document.createRange()
    contents.selectNodeContents(anchor)
    selection.removeAllRanges()
    selection.addRange(contents)
    document.execCommand('unlink', false)
  } else {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only absolute HTTP(S) links are supported')
    if (anchor) anchor.setAttribute('href', url.href)
    else {
      if (range.collapsed) return false
      document.execCommand('createLink', false, url.href)
    }
  }
  rememberRichSelection(editable)
  return true
}

export function formatRichInline(editable, format) {
  const range = restoreRichRange(editable)
  if (!range) return false
  if (format === 'bold' || format === 'italic') document.execCommand(format, false)
  else if (format === 'code') {
    if (range.collapsed) return false
    const code = document.createElement('code')
    code.append(range.extractContents())
    range.insertNode(code)
    const selection = globalThis.getSelection()
    const next = document.createRange()
    next.selectNodeContents(code)
    selection.removeAllRanges()
    selection.addRange(next)
  } else return false
  rememberRichSelection(editable)
  return true
}

export function richEditorForControl(control) {
  const row = control.closest('.rich-block')
  const editables = [...(row?.querySelectorAll('[data-rich-inline]') ?? [])]
  return editables.find(item => item === row.closest('.block-editor')?.__activeRichInline) ??
    (editables.length === 1 ? editables[0] : null)
}

export function formatRichSelection(control) {
  const editable = richEditorForControl(control)
  return editable ? formatRichInline(editable, control.dataset.format) : false
}

export function updateRichToolbar(editable) {
  const row = editable?.closest('.rich-block')
  if (!row) return
  const range = activeRange(editable)
  const anchor = range ? linkAncestor(range.startContainer, editable) : null
  const code = range ? (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement)?.closest('code') : null
  for (const control of row.querySelectorAll('[data-format]')) {
    const format = control.dataset.format
    const active = format === 'bold' || format === 'italic'
      ? document.queryCommandState(format)
      : format === 'link' ? Boolean(anchor) : format === 'code' ? Boolean(code && editable.contains(code)) : false
    control.setAttribute('aria-pressed', String(active))
  }
}

function textOffset(editable, container, offset) {
  const range = document.createRange()
  range.selectNodeContents(editable)
  range.setEnd(container, offset)
  return readInlines(range.cloneContents()).reduce((sum, segment) => sum + segment.text.length, 0)
}

function sliceInlines(inlines, start, end = Infinity) {
  const output = []
  let position = 0
  for (const segment of inlines) {
    const segmentEnd = position + segment.text.length
    const from = Math.max(0, start - position)
    const to = Math.min(segment.text.length, end - position)
    if (to > from) output.push({ ...segment, text: segment.text.slice(from, to) })
    position = segmentEnd
  }
  return output
}

export function richCaretOffset(editable) {
  const selection = globalThis.getSelection()
  if (!selection?.rangeCount || !editable.contains(selection.focusNode)) return null
  return textOffset(editable, selection.focusNode, selection.focusOffset)
}

export function restoreRichCaret(editable, requestedOffset) {
  let remaining = Math.max(0, requestedOffset)
  let point = null
  function visit(node) {
    if (point) return
    if (node.nodeType === Node.TEXT_NODE) {
      if (remaining <= node.data.length) point = { container: node, offset: remaining }
      else remaining -= node.data.length
      return
    }
    if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BR') {
      if (remaining === 0) point = { container: node.parentNode, offset: [...node.parentNode.childNodes].indexOf(node) }
      else remaining -= 1
      return
    }
    for (const child of node.childNodes) {
      visit(child)
      if (point) return
    }
  }
  visit(editable)
  if (!point) point = { container: editable, offset: editable.childNodes.length }
  const range = document.createRange()
  range.setStart(point.container, point.offset)
  range.collapse(true)
  const selection = globalThis.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
  rememberRichSelection(editable)
}

export function splitRichAtSelection(article, data, editable) {
  const selection = globalThis.getSelection()
  if (!selection?.rangeCount || !editable.contains(selection.anchorNode) || !editable.contains(selection.focusNode)) return null
  const range = selection.getRangeAt(0)
  const row = editable.closest('.rich-block')
  const region = editable.closest('[data-rich-region]').dataset.richRegion
  const index = Number(row.dataset.richBlockIndex)
  captureEditorData(article, data)
  const block = data.rich[region][index]
  const start = textOffset(editable, range.startContainer, range.startOffset)
  const end = textOffset(editable, range.endContainer, range.endOffset)
  if (block.type === 'list') {
    const itemIndex = Number(editable.dataset.listItemIndex)
    const item = block.items[itemIndex]
    const right = sliceInlines(item.inlines, end)
    item.inlines = sliceInlines(item.inlines, 0, start)
    block.items.splice(itemIndex + 1, 0, { inlines: right })
    return `rich:${region}:${index}:item:${itemIndex + 1}`
  }
  const right = sliceInlines(block.inlines, end)
  block.inlines = sliceInlines(block.inlines, 0, start)
  data.rich[region].splice(index + 1, 0, { type: 'paragraph', inlines: right })
  return `rich:${region}:${index + 1}`
}

function assignNestedFocusKeys(article) {
  for (const nested of article.querySelectorAll('[data-nested-key]')) {
    const prefix = `nested:${nested.dataset.nestedKey}`
    for (const control of nested.querySelectorAll('[data-focus-key]')) {
      control.dataset.focusKey = `${prefix}:${control.dataset.focusKey}`
    }
    const first = nested.querySelector('[data-path]')
    if (first) first.dataset.focusKey = `${prefix}:first`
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
      dataset: index === 0 ? { focusKey: 'conflict' } : {},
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
      dataset: { blockType: block.type, blockId: block.id ?? '', focusKey: 'block' },
      attributes: { tabindex: '-1', 'aria-labelledby': `heading-${block.id}` }
    })
    const heading = element('div', { className: 'block-heading' })
    const names = element('div')
    const index = screen.blocks.indexOf(block)
    names.append(
      element('h2', { text: BLOCK_NAMES[block.type] ?? block.type, attributes: { id: `heading-${block.id}` } }),
      element('p', { className: 'block-position', text: `Block ${index + 1} of ${screen.blocks.length}` }),
      element('p', { className: 'block-id', text: `Semantic ID · ${block.id}` })
    )
    const controls = element('div', { className: 'block-toolbar', attributes: { role: 'toolbar', 'aria-label': `${BLOCK_NAMES[block.type]} ${block.id} actions` } })
    const insertBefore = button('Add before', 'block-add-before', { disabled, ariaLabel: `Add a Content Block before ${BLOCK_NAMES[block.type]} ${block.id}` })
    const insertAfter = button('Add after', 'block-add-after', { disabled, ariaLabel: `Add a Content Block after ${BLOCK_NAMES[block.type]} ${block.id}` })
    insertAfter.setAttribute('aria-keyshortcuts', 'Control+Alt+A Meta+Alt+A')
    const duplicate = button('Duplicate', 'block-duplicate', { disabled, ariaLabel: `Duplicate applied ${BLOCK_NAMES[block.type]} ${block.id}` })
    duplicate.title = 'Copy the last applied content immediately after this block. The engine generates every semantic ID; Scripture rights confirmations are cleared.'
    duplicate.setAttribute('aria-keyshortcuts', 'Control+Alt+D Meta+Alt+D')
    controls.append(
      button('↑', 'block-up', { dataset: { blockAction: 'up' }, disabled: disabled || index === 0, ariaLabel: `Move ${BLOCK_NAMES[block.type]} up` }),
      button('↓', 'block-down', { dataset: { blockAction: 'down' }, disabled: disabled || index === screen.blocks.length - 1, ariaLabel: `Move ${BLOCK_NAMES[block.type]} down` }),
      insertBefore,
      insertAfter,
      duplicate,
      button('Remove', 'block-remove', { dataset: { blockAction: 'remove' }, disabled, ariaLabel: `Remove ${BLOCK_NAMES[block.type]} ${block.id}` })
    )
    heading.append(names, controls)
    article.append(heading)

    if (studioDocument.screens.length > 1) {
      const mover = element('div', { className: 'block-screen-mover' })
      const select = element('select', {
        dataset: { blockAction: 'move-to-screen', focusKey: 'screen' },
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
      dataset: { focusKey: 'apply' },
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

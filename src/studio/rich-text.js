import { marked } from 'marked'

// This is a small, server-side editing projection for the approved Studio
// rich-text core. It is not a manuscript serializer: unchanged source remains
// in the document engine, and unsupported/ambiguous regions are read-only.

function mergeSegment(segments, segment) {
  if (!segment.text) return
  const previous = segments.at(-1)
  if (previous && ['bold', 'italic', 'code', 'link'].every(key => previous[key] === segment[key])) {
    previous.text += segment.text
  } else {
    segments.push(segment)
  }
}

function inlineProjection(tokens, marks = {}, segments = []) {
  for (const token of tokens ?? []) {
    if (token.type === 'text' || token.type === 'escape') {
      if (token.tokens) inlineProjection(token.tokens, marks, segments)
      else mergeSegment(segments, { text: token.text, ...marks })
    } else if (token.type === 'strong') {
      inlineProjection(token.tokens, { ...marks, bold: true }, segments)
    } else if (token.type === 'em') {
      inlineProjection(token.tokens, { ...marks, italic: true }, segments)
    } else if (token.type === 'codespan') {
      if (token.text.includes('\n')) throw new Error('Multiline inline code is not supported by the graphical editor')
      if (marks.bold || marks.italic || marks.link) throw new Error('Inline code combined with other marks is not supported by the graphical editor')
      mergeSegment(segments, { text: token.text, ...marks, code: true })
    } else if (token.type === 'link') {
      const url = new URL(token.href)
      if (!['http:', 'https:'].includes(url.protocol) || token.title) throw new Error('Only absolute HTTP(S) links without titles are editable')
      inlineProjection(token.tokens, { ...marks, link: url.href }, segments)
    } else if (token.type === 'br') {
      mergeSegment(segments, { text: '\n', ...marks })
    } else {
      throw new Error(`Unsupported inline construct: ${token.type}`)
    }
  }
  return segments
}

export function projectEditorRichText(source) {
  try {
    if (typeof source !== 'string' || source.includes('<!--')) throw new Error('Editorial comments require source-preserving manual review')
    const blocks = []
    for (const token of marked.lexer(source)) {
      if (token.type === 'space') continue
      if (token.type === 'paragraph') {
        blocks.push({ type: 'paragraph', inlines: inlineProjection(token.tokens) })
      } else if (token.type === 'heading' && [2, 3].includes(token.depth)) {
        blocks.push({ type: 'heading', level: token.depth, inlines: inlineProjection(token.tokens) })
      } else {
        throw new Error(`Unsupported rich-text block: ${token.type}`)
      }
    }
    return { editable: true, blocks: blocks.length ? blocks : [{ type: 'paragraph', inlines: [] }] }
  } catch (error) {
    return { editable: false, reason: error.message, blocks: [] }
  }
}

function assertModel(model) {
  if (!model || typeof model !== 'object' || Array.isArray(model) || !Array.isArray(model.blocks) || model.blocks.length > 10000) {
    throw new Error('Rich-text content must contain a bounded blocks array')
  }
}

function escapeText(value) {
  return value
    .replace(/[\\`*_[\]<>~]/g, character => `\\${character}`)
    .replace(/^([#+\-=])/gm, '\\$1')
    .replace(/^(\d+)([.)])(?=\s)/gm, '$1\\$2')
    .replace(/\n/g, '  \n')
}

function escapeCode(value) {
  if (value.includes('\n')) throw new Error('Inline code cannot contain a newline')
  const longest = Math.max(0, ...[...value.matchAll(/`+/g)].map(match => match[0].length))
  const fence = '`'.repeat(longest + 1)
  const padding = value.startsWith('`') || value.endsWith('`') || value.startsWith(' ') || value.endsWith(' ') ? ' ' : ''
  return `${fence}${padding}${value}${padding}${fence}`
}

function canonicalSegment(segment) {
  if (!segment || typeof segment !== 'object' || Array.isArray(segment) || typeof segment.text !== 'string') {
    throw new Error('Each rich-text segment must contain text')
  }
  const result = { text: segment.text }
  for (const key of ['bold', 'italic', 'code']) {
    if (segment[key] !== undefined && typeof segment[key] !== 'boolean') throw new Error(`Rich-text ${key} must be Boolean`)
    if (segment[key]) result[key] = true
  }
  if (segment.link !== undefined) {
    if (typeof segment.link !== 'string') throw new Error('A rich-text link must be a string')
    const url = new URL(segment.link)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only absolute HTTP(S) links are supported')
    result.link = url.href
  }
  if (result.code && (result.bold || result.italic || result.link)) {
    throw new Error('Inline code cannot be combined with other marks in the minimal editor')
  }
  return result
}

function canonicalBlocks(model) {
  assertModel(model)
  const blocks = model.blocks.map(block => {
    if (!block || typeof block !== 'object' || Array.isArray(block) || !Array.isArray(block.inlines)) {
      throw new Error('Each rich-text block must contain inline segments')
    }
    const inlines = []
    for (const segment of block.inlines) mergeSegment(inlines, canonicalSegment(segment))
    if (block.type === 'paragraph') return { type: 'paragraph', inlines }
    if (block.type === 'heading' && [2, 3].includes(block.level)) return { type: 'heading', level: block.level, inlines }
    throw new Error('Rich-text blocks must be paragraphs or level 2/3 headings')
  })
  return blocks.length ? blocks : [{ type: 'paragraph', inlines: [] }]
}

function serializeInline({ text, bold, italic, code }) {
  if (code) return escapeCode(text)
  let value = escapeText(text)
  if (bold) value = `**${value}**`
  if (italic) value = `*${value}*`
  return value
}

function serializeLink(text, href) {
  const destination = /[()]/.test(href) ? `<${href}>` : href
  return `[${text}](${destination})`
}

function serializeInlines(inlines) {
  let output = ''
  let linkText = ''
  let href
  for (const segment of inlines) {
    if (href && href !== segment.link) {
      output += serializeLink(linkText, href)
      linkText = ''
    }
    href = segment.link
    const text = serializeInline(segment)
    if (href) linkText += text
    else output += text
  }
  if (href) output += serializeLink(linkText, href)
  return output
}

function matchesBlocks(projection, expected) {
  return projection.editable && JSON.stringify(canonicalBlocks(projection)) === JSON.stringify(expected)
}

export function editorRichTextMatches(projection, model) {
  return matchesBlocks(projection, canonicalBlocks(model))
}

export function serializeEditorRichText(model) {
  const expected = canonicalBlocks(model)
  const source = expected.map(block => {
    const text = serializeInlines(block.inlines)
    return block.type === 'heading' ? `${'#'.repeat(block.level)} ${text}` : text
  }).join('\n\n')
  const projection = projectEditorRichText(source)
  if (!matchesBlocks(projection, expected)) {
    const reason = projection.editable ? '' : ` (${projection.reason})`
    throw new Error(`This rich-text edit cannot round-trip without changing its text, formatting, or structure${reason}. Revise the draft and try again.`)
  }
  return source
}

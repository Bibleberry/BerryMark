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
      } else if (token.type === 'blockquote') {
        if (token.tokens.length !== 1 || token.tokens[0].type !== 'paragraph') {
          throw new Error('Only single-paragraph block quotations are editable')
        }
        blocks.push({ type: 'blockquote', inlines: inlineProjection(token.tokens[0].tokens) })
      } else if (token.type === 'list') {
        if (token.loose || (token.ordered && token.start !== 1)) {
          throw new Error('Loose, nested, or non-1-starting lists require source-preserving manual review')
        }
        const items = token.items.map(item => {
          if (item.task || item.loose || item.tokens.length !== 1 || !['text', 'paragraph'].includes(item.tokens[0].type)) {
            throw new Error('Task, loose, nested, and multi-block list items are not editable')
          }
          return { inlines: inlineProjection(item.tokens[0].tokens) }
        })
        blocks.push({ type: 'list', ordered: token.ordered, items })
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

function serializeInline(segment) {
  if (!segment || typeof segment !== 'object' || Array.isArray(segment) || typeof segment.text !== 'string') {
    throw new Error('Each rich-text segment must contain text')
  }
  for (const key of ['bold', 'italic', 'code']) {
    if (segment[key] !== undefined && typeof segment[key] !== 'boolean') throw new Error(`Rich-text ${key} must be Boolean`)
  }
  if (segment.code && (segment.bold || segment.italic || segment.link)) throw new Error('Inline code cannot be combined with other marks in the minimal editor')
  let href
  if (segment.link !== undefined) {
    if (typeof segment.link !== 'string') throw new Error('A rich-text link must be a string')
    const url = new URL(segment.link)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only absolute HTTP(S) links are supported')
    href = url.href.replace(/[()\s]/g, character => encodeURIComponent(character))
  }
  let prefix = ''
  let suffix = ''
  let value = segment.text
  if (!segment.code && (segment.bold || segment.italic || href)) {
    const leading = value.match(/^\s+/)?.[0] ?? ''
    const remaining = value.slice(leading.length)
    const trailing = remaining.match(/\s+$/)?.[0] ?? ''
    const core = remaining.slice(0, remaining.length - trailing.length)
    if (core) {
      prefix = escapeText(leading)
      suffix = escapeText(trailing)
      value = core
    } else {
      segment = { text: value }
    }
  }
  let text = segment.code ? escapeCode(value) : escapeText(value)
  if (segment.bold) text = `**${text}**`
  if (segment.italic) text = `*${text}*`
  if (segment.link !== undefined && (prefix || suffix || value.trim())) text = `[${text}](${href})`
  return prefix + text + suffix
}

function serializeInlines(inlines) {
  if (!Array.isArray(inlines)) throw new Error('Each rich-text block or list item must contain inline segments')
  return inlines.map(serializeInline).join('')
}

export function serializeEditorRichText(model) {
  assertModel(model)
  const output = []
  for (const block of model.blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      throw new Error('Each rich-text block must be an object')
    }
    if (block.type === 'paragraph') output.push(serializeInlines(block.inlines))
    else if (block.type === 'blockquote') output.push(`> ${serializeInlines(block.inlines).replace(/\n/g, '\n> ')}`)
    else if (block.type === 'heading' && [2, 3].includes(block.level)) output.push(`${'#'.repeat(block.level)} ${serializeInlines(block.inlines)}`)
    else if (block.type === 'list') {
      if (typeof block.ordered !== 'boolean' || !Array.isArray(block.items) || block.items.length > 10000) {
        throw new Error('Rich-text lists must have an ordered flag and a bounded items array')
      }
      output.push(block.items.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Each rich-text list item must be an object')
        const marker = block.ordered ? `${index + 1}.` : '-'
        return `${marker} ${serializeInlines(item.inlines).replace(/\n/g, '\n  ')}`
      }).join('\n'))
    } else throw new Error('Rich-text blocks must be paragraphs, level 2/3 headings, block quotations, or lists')
  }
  return output.join('\n\n').replace(/\n{3,}/g, '\n\n')
}

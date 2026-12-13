import { guideInvisibleCharacters, guideVisibleCharacters } from './guide-characters.ts'

export type GuideSpan = { text: string; bold: boolean }
export type GuideBlock =
  | { type: 'blank' }
  | { type: 'paragraph' | 'quote'; spans: GuideSpan[] }
  | { type: 'heading'; level: 2 | 3; spans: GuideSpan[] }
  | { type: 'list_item'; ordered: false; spans: GuideSpan[] }
  | { type: 'list_item'; ordered: true; number: number; spans: GuideSpan[] }
  | { type: 'image'; image_id: string; caption: string }

export type GuideIssue = { error_code: string; block_index?: number; image_position?: number }
export const guideLimits = {
  title: 120,
  body: 12000,
  blocks: 500,
  caption: 120,
  references: 30,
  images: 10,
}
const reserved = new Set('\\*#>-+.![]()`_<|~')
const whitespace =
  '\\u0009-\\u000d \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const titleEdges = new RegExp('^[' + whitespace + '\\ufeff]+|[' + whitespace + '\\ufeff]+$', 'gu')
const textEdges = new RegExp('^[' + whitespace + ']+|[' + whitespace + ']+$', 'gu')
const spaces = new RegExp('[' + whitespace + ']+', 'gu')
function prohibited(value: string) {
  for (const char of value) {
    const point = char.codePointAt(0)!
    if (
      (point < 32 && point !== 9) ||
      (point >= 127 && point <= 159) ||
      point === 0x2028 ||
      point === 0x2029 ||
      (point >= 0xd800 && point <= 0xdfff)
    )
      return true
  }
  return false
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export const guideImageId = (id: unknown): id is string =>
  typeof id === 'string' && uuid.test(id) && id !== '00000000-0000-0000-0000-000000000000'
export const guidePlainText = (value: string) =>
  Array.from(value, (char) => (reserved.has(char) ? '\\' + char : char)).join('')
export const guideLineEndings = (value: string) => value.replace(/\r\n?/g, '\n')
export const guideVisibleText = (value: string) =>
  guideVisibleCharacters.test(value.replace(guideInvisibleCharacters, ''))
export const guideTitle = (value: string) => value.replace(titleEdges, '')
export const guideText = (block: GuideBlock) =>
  'spans' in block ? block.spans.map(({ text }) => text).join('') : ''

export function mergeGuideSpans(spans: GuideSpan[]) {
  const result: GuideSpan[] = []
  for (const { text, bold } of spans) {
    if (!text) continue
    const last = result[result.length - 1]
    if (last?.bold === bold) last.text += text
    else result.push({ text, bold })
  }
  return result
}

function decodeText(value: string, allowBold: boolean): GuideSpan[] | undefined {
  if (prohibited(value)) return
  const spans: GuideSpan[] = []
  let bold = false
  let segment = ''
  for (let index = 0; index < value.length; index++) {
    const char = value[index]!
    if (char === '\\') {
      const literal = value[++index]
      if (!literal || !reserved.has(literal)) return
      segment += literal
    } else if (allowBold && char === '*' && value[index + 1] === '*') {
      if (bold && !segment) return
      spans.push({ text: segment, bold })
      segment = ''
      bold = !bold
      index++
    } else if (reserved.has(char)) return
    else segment += char
  }
  if (bold) return
  spans.push({ text: segment, bold })
  return mergeGuideSpans(spans)
}

export function parseGuideBody(source: string, imageIds: readonly string[]) {
  const body = guideLineEndings(source)
  const blocks: GuideBlock[] = []
  let expected = 1
  if (!body) return blocks
  for (const line of body.split('\n')) {
    const match = /^(### |## |> |- |[1-9][0-9]*\. )/.exec(line)
    const mark = match?.[0] ?? ''
    const position = blocks.length
    if (line.startsWith('![')) {
      const reference = /^!\[((?:\\.|[^\\\]])*)\]\(guide-image:([^)]*)\)$/.exec(line)
      if (!reference || !guideImageId(reference[2]))
        throw {
          error_code: 'GUIDE_IMAGE_TARGET_INVALID',
          block_index: position,
        } satisfies GuideIssue
      const caption = decodeText(reference[1]!, false)
      if (!caption)
        throw { error_code: 'GUIDE_MARKDOWN_INVALID', block_index: position } satisfies GuideIssue
      if (!imageIds.includes(reference[2]))
        throw { error_code: 'GUIDE_IMAGE_INVALID', block_index: position } satisfies GuideIssue
      blocks.push({
        type: 'image',
        image_id: reference[2],
        caption: caption.map(({ text }) => text).join(''),
      })
      expected = 1
      continue
    }
    const spans = decodeText(line.slice(mark.length), true)
    if (!spans)
      throw { error_code: 'GUIDE_MARKDOWN_INVALID', block_index: position } satisfies GuideIssue
    if (mark.endsWith('. ')) {
      if (mark !== expected + '. ')
        throw { error_code: 'GUIDE_MARKDOWN_INVALID', block_index: position } satisfies GuideIssue
      blocks.push({ type: 'list_item', ordered: true, number: expected++, spans })
      continue
    }
    expected = 1
    if (!line) blocks.push({ type: 'blank' })
    else if (mark.startsWith('#'))
      blocks.push({ type: 'heading', level: mark.length === 3 ? 2 : 3, spans })
    else if (mark === '> ') blocks.push({ type: 'quote', spans })
    else if (mark === '- ') blocks.push({ type: 'list_item', ordered: false, spans })
    else blocks.push({ type: 'paragraph', spans })
  }
  return blocks
}

export function serializeGuideBody(blocks: readonly GuideBlock[]) {
  let step = 0
  return blocks
    .map((block) => {
      if (block.type === 'list_item' && block.ordered) step++
      else step = 0
      if (block.type === 'blank') return ''
      if (block.type === 'image')
        return '![' + guidePlainText(block.caption) + '](guide-image:' + block.image_id + ')'
      const text = mergeGuideSpans(block.spans)
        .map(({ bold, text }) => {
          const literal = guidePlainText(text)
          return bold ? '**' + literal + '**' : literal
        })
        .join('')
      if (block.type === 'heading') return (block.level === 2 ? '## ' : '### ') + text
      if (block.type === 'quote') return '> ' + text
      if (block.type === 'list_item') return (block.ordered ? step + '. ' : '- ') + text
      return text
    })
    .join('\n')
}

// 对随机结构、缺项和非法样式关闭展示。渲染只消费通过校验的固定字段。
export function guideProjection(blocks: unknown, imageIds: unknown): blocks is GuideBlock[] {
  if (!Array.isArray(blocks) || blocks.length > guideLimits.blocks || !validGuideImageIds(imageIds))
    return false
  let step = 0
  let images = 0
  for (const block of blocks) {
    if (!block || typeof block !== 'object') return false
    if (block.type === 'list_item' && block.ordered === true) step++
    else step = 0
    if (block.type === 'blank') continue
    if (block.type === 'image') {
      if (
        ++images > guideLimits.references ||
        !imageIds.includes(block.image_id) ||
        typeof block.caption !== 'string' ||
        Array.from(block.caption).length > guideLimits.caption ||
        prohibited(block.caption)
      )
        return false
      continue
    }
    if (block.type === 'heading') {
      if (block.level !== 2 && block.level !== 3) return false
    } else if (block.type === 'list_item') {
      if (typeof block.ordered !== 'boolean' || (block.ordered && block.number !== step))
        return false
    } else if (block.type !== 'paragraph' && block.type !== 'quote') return false
    if (!Array.isArray(block.spans) || (block.type === 'paragraph' && !block.spans.length))
      return false
    let last: boolean | undefined
    for (const span of block.spans) {
      if (
        !span ||
        typeof span.text !== 'string' ||
        !span.text ||
        prohibited(span.text) ||
        typeof span.bold !== 'boolean' ||
        span.bold === last
      )
        return false
      last = span.bold
    }
  }
  return Array.from(serializeGuideBody(blocks)).length <= guideLimits.body
}

export function guideBodyMatchesProjection(source: string, blocks: unknown, imageIds: string[]) {
  if (!guideProjection(blocks, imageIds)) return false
  try {
    const parsed = parseGuideBody(source, imageIds)
    return (
      parsed.length === blocks.length && serializeGuideBody(parsed) === serializeGuideBody(blocks)
    )
  } catch {
    return false
  }
}

export function validGuideImageIds(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= guideLimits.images &&
    ids.every(guideImageId) &&
    new Set(ids).size === ids.length
  )
}

export function guideExcerpt(blocks: GuideBlock[]) {
  const text = blocks
    .filter((block) => block.type !== 'image')
    .map(guideText)
    .join('\n')
  return guideVisibleText(text)
    ? Array.from(text.replace(spaces, ' ').replace(textEdges, '')).slice(0, 120).join('')
    : ''
}

export function checkGuideDraft(
  title: string,
  body: string,
  imageIds: string[],
): GuideIssue | undefined {
  if (title.includes('\t') || prohibited(title)) return { error_code: 'GUIDE_MARKDOWN_INVALID' }
  if (Array.from(title).length > guideLimits.title) return { error_code: 'GUIDE_TITLE_LIMIT' }
  if (imageIds.length > guideLimits.images)
    return { error_code: 'GUIDE_IMAGE_LIMIT', image_position: guideLimits.images }
  if (!validGuideImageIds(imageIds)) return { error_code: 'GUIDE_IMAGE_LIST_INVALID' }
  let blocks: GuideBlock[]
  try {
    blocks = parseGuideBody(body, imageIds)
  } catch (issue) {
    return issue as GuideIssue
  }
  let length = 0
  let count = 0
  const lines = guideLineEndings(body).split('\n')
  for (const [index, block] of blocks.entries()) {
    const issue = (error_code: string) => ({ error_code, block_index: index })
    length += Array.from(lines[index]!).length + Number(index > 0)
    if (length > guideLimits.body) return issue('GUIDE_BODY_LIMIT')
    if (index >= guideLimits.blocks) return issue('GUIDE_BLOCK_LIMIT')
    if (block.type !== 'image') continue
    const image_position = imageIds.indexOf(block.image_id)
    if (Array.from(block.caption).length > guideLimits.caption)
      return { ...issue('GUIDE_CAPTION_LIMIT'), image_position }
    if (++count > guideLimits.references)
      return { ...issue('GUIDE_REFERENCE_LIMIT'), image_position }
  }
}

export function guideTail(blocks: readonly GuideBlock[], ids: readonly string[]) {
  const referenced = new Set(
    blocks.flatMap((block) => (block.type === 'image' ? [block.image_id] : [])),
  )
  return ids.filter((id) => !referenced.has(id))
}

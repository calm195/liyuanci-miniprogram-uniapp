import {
  guideLineEndings,
  guideText,
  mergeGuideSpans,
  type GuideBlock,
  type GuideSpan,
} from './guide-markdown.ts'

export type GuideEditorRow = { key: string; block: GuideBlock }
export type GuideEditorSelection = { key: string; start: number; end: number }
export type GuideEditorStyle =
  'body' | 'h2' | 'h3' | 'bold' | 'quote' | 'ordered' | 'unordered' | 'clear'

export function sliceGuideSpans(spans: GuideSpan[], start: number, end: number) {
  let index = 0
  const result: GuideSpan[] = []
  for (const span of spans) {
    const text = span.text.slice(Math.max(0, start - index), Math.max(0, end - index))
    if (text) result.push({ text, bold: span.bold })
    index += span.text.length
  }
  return result
}

export function guideRowOffset(text: string, value: number, end = false) {
  let offset = Math.max(0, Math.min(text.length, value))
  const char = text.charCodeAt(offset)
  if (char >= 0xdc00 && char <= 0xdfff) offset += end ? 1 : -1
  return offset
}

export function guideRowFormat(
  block: GuideBlock,
  style: GuideEditorStyle,
  start: number,
  end: number,
): GuideBlock {
  if (block.type === 'image') return block
  const spans = 'spans' in block ? block.spans : []
  if (style === 'bold') {
    const size = guideText(block).length
    if (size === 0) return block
    const from = guideRowOffset(guideText(block), start === end ? 0 : start)
    const until = guideRowOffset(guideText(block), start === end ? size : end, true)
    const selected = sliceGuideSpans(spans, from, until)
    const bold = !selected.every((span) => span.bold)
    const next = mergeGuideSpans([
      ...sliceGuideSpans(spans, 0, from),
      ...selected.map((span) => ({ ...span, bold })),
      ...sliceGuideSpans(spans, until, size),
    ])
    return block.type === 'blank' ? block : { ...block, spans: next }
  }
  if (style === 'h2' || style === 'h3')
    return { type: 'heading', level: style === 'h2' ? 2 : 3, spans }
  if (style === 'quote') return { type: 'quote', spans }
  if (style === 'ordered') return { type: 'list_item', ordered: true, number: 1, spans }
  if (style === 'unordered') return { type: 'list_item', ordered: false, spans }
  const next = style === 'clear' ? spans.map(({ text }) => ({ text, bold: false })) : spans
  return next.length ? { type: 'paragraph', spans: mergeGuideSpans(next) } : { type: 'blank' }
}

function withText(style: GuideBlock, spans: GuideSpan[]): GuideBlock {
  if (style.type === 'image' || style.type === 'blank' || style.type === 'paragraph')
    return spans.length ? { type: 'paragraph', spans } : { type: 'blank' }
  return { ...style, spans }
}

// 通过前后共同文字保留未编辑区的加粗。选择位置以原生 UTF-16 索引传递。
export function guideRowInput(block: GuideBlock, input: string) {
  const oldText = guideText(block)
  const value = guideLineEndings(input)
  const old = Array.from(oldText)
  const next = Array.from(value)
  let prefix = 0
  while (prefix < old.length && old[prefix] === next[prefix]) prefix++
  let suffix = 0
  while (
    suffix < old.length - prefix &&
    suffix < next.length - prefix &&
    old[old.length - suffix - 1] === next[next.length - suffix - 1]
  )
    suffix++
  const start = old.slice(0, prefix).join('').length
  const end = old.length > suffix ? old.slice(0, old.length - suffix).join('').length : 0
  const spans = 'spans' in block ? block.spans : []
  const middle = next.slice(prefix, next.length - suffix).join('')
  const before = sliceGuideSpans(spans, 0, start)
  const after = sliceGuideSpans(spans, end, oldText.length)
  const bold = before[before.length - 1]?.bold ?? false
  const lines = middle.split('\n')
  if (lines.length === 1)
    return [withText(block, mergeGuideSpans([...before, { text: middle, bold }, ...after]))]
  const keepList = block.type === 'list_item' && oldText !== ''
  if (block.type === 'list_item' && value === '\n')
    return [{ type: 'blank' }] satisfies GuideBlock[]
  return lines.map((text, index) => {
    const first = index === 0
    const last = index === lines.length - 1
    const parts = mergeGuideSpans([
      ...(first ? before : []),
      { text, bold },
      ...(last ? after : []),
    ])
    return withText(first || keepList ? block : { type: 'blank' }, parts)
  })
}

export function splitGuideParagraph(
  block: GuideBlock,
  position: number,
): [GuideBlock | undefined, GuideBlock | undefined] {
  if (block.type === 'blank') return [undefined, undefined]
  if (block.type !== 'paragraph') return [block, undefined]
  const size = guideText(block).length
  const cut = guideRowOffset(guideText(block), position)
  const before = sliceGuideSpans(block.spans, 0, cut)
  const after = sliceGuideSpans(block.spans, cut, size)
  return [
    before.length ? { ...block, spans: before } : undefined,
    after.length ? { ...block, spans: after } : undefined,
  ]
}

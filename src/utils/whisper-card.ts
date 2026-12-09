type Segmenter = new (
  locale: string,
  options: { granularity: 'grapheme' },
) => {
  segment: (value: string) => Iterable<{ segment: string }>
}

function glyphs(value: string): string[] {
  const segmenter =
    typeof Intl === 'undefined' ? undefined : (Intl as { Segmenter?: Segmenter }).Segmenter
  if (segmenter)
    return Array.from(
      new segmenter('zh', { granularity: 'grapheme' }).segment(value),
      (item) => item.segment,
    )
  // 旧基础库无 Segmenter 时，仍把组合标记、区域旗帜及连接表情留在同一组。
  return (
    value.match(
      /\p{Regional_Indicator}{1,2}|[^\u200d][\p{M}\p{Emoji_Modifier}]*(?:\u200d[^\u200d][\p{M}\p{Emoji_Modifier}]*)*|\u200d/gu,
    ) ?? []
  )
}

export function whisperExcerpt(body: string): string {
  const units = glyphs(body.trim().replace(/\s+/gu, ' '))
  return units.length > 60 ? units.slice(0, 60).join('') + '…' : units.join('')
}

export function whisperCardLines(value: string, fits: (text: string) => boolean, limit: number) {
  const lines: string[] = []
  let line: string[] = []
  for (const unit of glyphs(value)) {
    if (line.length && !fits(line.join('') + unit)) {
      if (lines.length === limit - 1) {
        while (line.length && !fits(line.join('') + '…')) line.pop()
        return [...lines, line.join('') + '…']
      }
      lines.push(line.join(''))
      line = []
    }
    line.push(unit)
  }
  if (line.length) lines.push(line.join(''))
  return lines
}

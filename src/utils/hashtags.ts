import { topicCharacters } from './topic-characters.ts'

const topicName = new RegExp(`^${topicCharacters}+$`, 'u')

// 以原文码点判断长度，展示保留作者写法；归一键仅用于同一标签的识别。
export function hashtagKey(name: string) {
  if (!topicName.test(name) || Array.from(name).length > 20) return ''
  return name.normalize('NFKC').replace(/[A-Z]/g, (letter) => letter.toLowerCase())
}

function* scanHashtags(value: string) {
  const pattern = new RegExp(`[#＃](${topicCharacters}+)`, 'gu')
  let match: RegExpExecArray | null
  while ((match = pattern.exec(value))) {
    const name = match[1]!
    const key = hashtagKey(name)
    if (key) yield { text: match[0], name, key, start: match.index }
  }
}

export function hashtagParts(value: string) {
  const parts: { text: string; name?: string }[] = []
  let end = 0
  for (const { text, name, start } of scanHashtags(value)) {
    if (start > end) parts.push({ text: value.slice(end, start) })
    parts.push({ text, name })
    end = start + text.length
  }
  if (end < value.length) parts.push({ text: value.slice(end) })
  return parts
}

// 标题优先，按全文首次出现的写法显示，聚合仍使用同一个规范键。
export function distinctHashtags(...texts: string[]) {
  const seen = new Map<string, { text: string; name: string }>()
  for (const value of texts) {
    for (const { text, name, key } of scanHashtags(value)) {
      if (!seen.has(key)) seen.set(key, { text, name })
    }
  }
  return [...seen.values()]
}

// 仅将末尾独立的一组标签移到卡片话题行，句中的井号和相邻标点按原文展示。
export function hashtagListSummary(value: string) {
  let end = value.trimEnd().length
  let cut = value.length
  for (const tag of [...scanHashtags(value)].reverse()) {
    if (tag.start + tag.text.length !== end) break
    end = tag.start
    while (end > 0 && /\s/u.test(value[end - 1]!)) end--
    if (end === 0 || end < tag.start || /[。！？；，、：.!?;,:]/u.test(value[end - 1]!)) cut = end
  }
  return value.slice(0, cut)
}

// 旧版本从原稿派生阅读排版；显式空数组表示作者已清空话题。
export function articleTopics(
  title: string,
  body: string,
  topics?: string[],
  inherited?: string[],
) {
  // 故事标题属于父心愿；服务端给出继承数组后，只从旧故事正文推导作者话题。
  const raw =
    topics ?? distinctHashtags(inherited === undefined ? title : '', body).map((tag) => tag.text)
  const tags = distinctHashtags(
    ...[...(inherited ?? []), ...raw].filter(
      (word) => typeof word === 'string' && /^[#＃]/u.test(word) && hashtagKey(word.slice(1)),
    ),
  )
  // 旧包改稿可能同时传来内嵌词和已保存话题；仅清理属于本版本话题的词。
  const keys = new Set(tags.map((tag) => hashtagKey(tag.name)))
  const inheritedKeys = inherited && new Set(inherited.map((topic) => hashtagKey(topic.slice(1))))
  const ownKeys = inherited ? new Set(raw.map((topic) => hashtagKey(topic.slice(1)))) : keys
  return {
    title: articleText(title, inheritedKeys ?? keys),
    body: articleText(body, ownKeys),
    tags,
  }
}

function articleText(value: string, keys: Set<string>) {
  if (!keys.size || !/[#＃]/u.test(value)) return value
  const lines = value.split(/\r?\n/u)
  return lines
    .flatMap((line) => {
      const tags = [...scanHashtags(line)].filter((tag) => keys.has(tag.key))
      if (!tags.length) return [line]
      let text = '',
        from = 0
      for (let i = 0; i < tags.length; i++) {
        const first = tags[i]!
        let end = first.start + first.text.length
        while (i + 1 < tags.length && /^[\s、，,]*$/u.test(line.slice(end, tags[i + 1]!.start))) {
          const next = tags[++i]!
          end = next.start + next.text.length
        }
        const before = line.slice(from, first.start),
          after = line.slice(end)
        if (!line.slice(0, first.start).trim() && (!after.trim() || /^\s/u.test(after))) {
          from = end + after.length - after.trimStart().length
        } else if (!after.trim() && /[\s。！？；，、：.!?;,:]$/u.test(before)) {
          text += before.trimEnd()
          from = line.length
        } else {
          // 句中词承担语义，只去井号，例如「相约#图书馆 自习」。
          text += before + line.slice(first.start, end).replace(/[#＃]/gu, '')
          from = end
        }
      }
      const cleaned = text + line.slice(from)
      return cleaned.trim() ? [cleaned] : []
    })
    .join('\n')
    .trim()
}

export const hashtagUrl = (name: string) => '/pages/hashtags/index?tag=' + encodeURIComponent(name)
export type HashtagKind = 'wish' | 'whisper' | 'story'
export interface HashtagItem {
  kind: HashtagKind
  id: string
  title: string
  summary: string
  author_label: string
  published_at: string
}
export const hashtagSources = { wish: '心愿', whisper: '悄悄话', story: '还愿故事' } as const
export function hashtagDetail(item: HashtagItem) {
  const path = { wish: 'wish-detail/index', whisper: 'whispers/detail', story: 'stories/index' }[
    item.kind
  ]
  return '/pages/' + path + '?id=' + encodeURIComponent(item.id)
}

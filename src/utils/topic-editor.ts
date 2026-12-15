import { articleTopics, distinctHashtags, hashtagKey } from './hashtags.ts'
import { topicCharacters } from './topic-characters.ts'

const topicInsertion = new RegExp(`[#＃](${topicCharacters}*)`, 'gu')

export type TopicField = 'title' | 'body'
export type TopicSelection = { topics: string[]; titleTopics: string[] }
const keyOf = (topic: string) => hashtagKey(topic.slice(1))

export function editableArticle(
  title: string,
  body: string,
  topics?: string[],
  titleTopics?: string[],
) {
  const article = articleTopics(title, body, topics)
  const inTitle = new Set(
    (
      titleTopics ??
      (topics === undefined ? articleTopics(title, '').tags.map((tag) => tag.text) : [])
    ).map(keyOf),
  )
  const words = article.tags.map((tag) => tag.text)
  return {
    title: article.title,
    body: article.body,
    topics: words,
    title_topics: words.filter((t) => inTitle.has(keyOf(t))),
  }
}

// 标题来源单独记录。正文先录入的同义标签后来出现在标题，仍保留首次写法。
export function changeTopic(
  selection: TopicSelection,
  old: string | undefined,
  next: string | undefined,
  field?: TopicField,
): TopicSelection {
  const topics = [...selection.topics]
  const titleKeys = new Set(selection.titleTopics.map(keyOf))
  const index = old === undefined ? -1 : topics.indexOf(old)
  const wasTitle = old !== undefined && titleKeys.has(keyOf(old))
  if (old !== undefined && index < 0) return selection
  if (old !== undefined) titleKeys.delete(keyOf(old))
  if (next === undefined) {
    if (index >= 0) topics.splice(index, 1)
  } else {
    const key = keyOf(next)
    if (!key) return selection
    const duplicate = topics.findIndex((t, i) => i !== index && keyOf(t) === key)
    if (duplicate >= 0) {
      if (index >= 0) topics.splice(index, 1)
    } else if (index >= 0) topics.splice(index, 1, next)
    else topics.push(next)
    if (field === 'title' || wasTitle) titleKeys.add(key)
  }
  return { topics, titleTopics: topics.filter((t) => titleKeys.has(keyOf(t))) }
}

// 正文话题的增删跟随原文，仍保留标题来源和仅通过话题入口添加的其他标签。
export function changeBodyTopics(selection: TopicSelection, previous: string, body: string) {
  if (!/[#＃]/u.test(previous) && !/[#＃]/u.test(body)) return selection
  const before = new Set(distinctHashtags(previous).map(({ name }) => hashtagKey(name)))
  const after = new Map(distinctHashtags(body).map(({ text, name }) => [hashtagKey(name), text]))
  const titleKeys = new Set(selection.titleTopics.map(keyOf))
  let result = selection
  for (const word of selection.topics) {
    const key = keyOf(word)
    if (before.has(key) && !after.has(key) && !titleKeys.has(key)) {
      result = changeTopic(result, word, undefined)
    }
  }
  for (const [key, word] of after) {
    if (!before.has(key)) result = changeTopic(result, undefined, word, 'body')
  }
  return result
}

// cursor 由原生控件提供，避免相同前后缀或选区替换时把光标后面的旧字吞入话题。
export function insertedSpan(previous: string, value: string, cursor?: number) {
  let from = 0
  let end = value.length
  let oldEnd = previous.length
  const hasCursor = cursor !== undefined && cursor >= 0
  const limit = hasCursor ? Math.min(cursor, end) : end
  while (end > limit && oldEnd && previous[oldEnd - 1] === value[end - 1]) {
    end--
    oldEnd--
  }
  while (from < oldEnd && from < limit && previous[from] === value[from]) from++
  while (!hasCursor && end > from && oldEnd > from && previous[oldEnd - 1] === value[end - 1]) {
    end--
    oldEnd--
  }
  return { from, end, inserted: value.slice(from, end) }
}

export function parseTopicInsertion(text: string, finishLast: boolean, inline = false) {
  const words: string[] = []
  let pending = ''
  let clean = ''
  let last = 0
  let previousTag = false
  for (const match of text.matchAll(topicInsertion)) {
    const [raw, name] = match
    const valid = !!hashtagKey(name!)
    const end = match.index! + raw.length
    const gap = text.slice(last, match.index)
    if (!(previousTag && valid && /^[ \t\u3000、]*$/u.test(gap))) clean += gap
    if (!finishLast && end === text.length) pending = raw
    else if (valid) words.push(raw)
    else clean += raw
    previousTag = valid
    // 行内输入时吃掉确认话题的单个空格或顿号，保留标点和换行。
    last = end + (inline && valid && /^[ \t\u3000、]/u.test(text.slice(end)) ? 1 : 0)
  }
  return { clean: clean + text.slice(last), words, pending }
}

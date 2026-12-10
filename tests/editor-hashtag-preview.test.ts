import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { nextTick } from 'vue'
import * as editor from '../src/utils/topic-editor.ts'
import { topicCharacters } from '../src/utils/topic-characters.ts'
import { loadRuntime, pageScript } from './support/page-runtime.ts'

async function setup() {
  const page = await loadRuntime(
    pageScript(new URL('../src/components/EditorHashtagPreview.vue', import.meta.url)) +
      '\nexport { fieldInput, topicInput, cancel, finish, edit, fields, native, cursor, focused, composing, endComposition, editExisting, remove, selected, keydown }',
    {
      ...editor,
      topicCharacters,
      defineProps: () => ({ title: '题', body: '前后', topics: [], titleTopics: [] }),
      defineEmits: () => () => {},
      defineExpose: () => {},
    },
  )
  return page
}
const input = (value: string, cursor = value.length) => ({ detail: { value, cursor } })
test('在中文正文中间输入井号，活动标签就地打字；结束后回到原光标，保留标点和换行', async () => {
  const p = await setup()
  assert.deepEqual(editor.insertedSpan('前草案后', '前#草案后', 4), {
    from: 1,
    end: 4,
    inserted: '#草案',
  })
  p.fieldInput('body', input('前＃后', 2))
  await nextTick()
  assert.equal(p.native.body, '前后')
  assert.equal(p.focused.value, 'topic')
  p.topicInput(input('自习'))
  assert.equal(p.edit.value.value, '自习')
  assert.deepEqual(p.selected.value.topics, [])
  p.topicInput(input('自习。'))
  await nextTick()
  assert.deepEqual(p.selected.value.topics, ['＃自习'])
  assert.equal(p.fields.body, '前。后')
  assert.equal(p.cursor.body, 2)
  assert.equal(p.focused.value, 'body')
  p.fieldInput('body', input('前。#后', 3))
  p.topicInput(input('复习'))
  p.finish(true, true)
  assert.equal(p.fields.body, '前。\n后')
})
test('中文合成结束前保持原焦点，连续中英文井号、粘贴、去重、改名、取消与独立删除', async () => {
  const p = await setup()
  p.composing.add('title')
  p.fieldInput('title', input('题＃'))
  assert.equal(p.edit.value, null)
  p.endComposition('title', input('题＃'))
  p.composing.add('topic')
  p.topicInput(input('中。'))
  assert.equal(p.edit.value.value, '中。')
  p.endComposition('topic', input('中文#'))
  assert.deepEqual(p.selected.value.topics, ['＃中文'])
  assert.equal(p.edit.value.mark, '#')
  p.topicInput(input('AI '))
  const pasted = '前#ＡＩ、#复习#自习后'
  p.fieldInput('body', input(pasted, pasted.length - 1))
  assert.deepEqual(p.selected.value, {
    topics: ['＃中文', '#AI', '#复习', '#自习'],
    titleTopics: ['＃中文', '#AI'],
  })
  p.editExisting('＃中文')
  p.topicInput(input('改名'))
  p.cancel()
  assert.equal(p.selected.value.topics[0], '＃中文')
  p.editExisting('#AI')
  p.topicInput(input('复习 '))
  assert.deepEqual(p.selected.value.titleTopics, ['＃中文', '#复习'])
  p.remove('＃中文')
  assert.equal(p.fields.title, '题')
  assert.deepEqual(p.selected.value.titleTopics, ['#复习'])
})
test('按原文码点限长；超长回到原文，空井号可以取消，明确空数组不重新抽取', async () => {
  const p = await setup()
  const name = '𠮷'.repeat(20)
  p.fieldInput('body', input('前#后', 2))
  p.topicInput(input(name))
  p.finish()
  assert.deepEqual(p.selected.value.topics, ['#' + name])
  p.fieldInput('body', input('前#后', 2))
  p.topicInput(input(name + '超'))
  p.finish()
  assert.equal(p.fields.body, '前#' + name + '超后')
  p.fieldInput('title', input('题＃'))
  p.keydown({ key: 'Backspace' })
  assert.equal(p.edit.value, null)
  assert.equal(p.fields.title, '题')
  assert.deepEqual(editor.editableArticle('旧题 #题', '旧文 #文'), {
    title: '旧题',
    body: '旧文',
    topics: ['#题', '#文'],
    title_topics: ['#题'],
  })
  assert.deepEqual(editor.editableArticle('旧题 #题', '旧文 #文', [], []), {
    title: '旧题 #题',
    body: '旧文 #文',
    topics: [],
    title_topics: [],
  })
})
test('三个编辑入口提交同一组件的干净文本和独立话题；故事继承标签只读', () => {
  for (const file of [
    'components/WishPond.vue',
    'components/WhisperPostEditor.vue',
    'pages/story-editor/index.vue',
  ]) {
    const text = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
    assert.match(text, /<EditorHashtagPreview\b/)
    assert.match(text, /v-model:topics=/)
    assert.match(text, /topicEditor\.value\?\.finish\(/)
    if (file.includes('story-editor')) assert.match(text, /:inherited-topics=/)
    else assert.match(text, /v-model:title-topics=/)
  }
})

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
      '\nexport { fieldInput, topicInput, cancel, finish, edit, fields, native, cursor, topicFocused, composing, endComposition, blurField, begin, remove, selected }',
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
test('正文输入井号保持原控件，保存时保留话题、标点、空格和换行', async () => {
  const p = await setup()
  assert.deepEqual(editor.insertedSpan('前草案后', '前#草案后', 4), {
    from: 1,
    end: 4,
    inserted: '#草案',
  })
  p.fieldInput('body', input('前＃后', 2))
  await nextTick()
  assert.equal(p.native.body, '前＃后')
  assert.equal(p.cursor.body, -1)
  assert.equal(p.edit.value, null)
  assert.equal(p.topicFocused.value, false)
  p.fieldInput('body', input('前＃自习。后', 5))
  p.fieldInput('body', input('前＃自习。后\n#复习  #读书'))
  assert.equal(p.finish(), true)
  await nextTick()
  assert.equal(p.fields.body, '前＃自习。后\n#复习  #读书')
  assert.equal(p.native.body, p.fields.body)
  assert.deepEqual(p.selected.value.topics, ['＃自习', '#复习', '#读书'])
})
test('标题失焦时保留孤立井号，正文中文候选上屏后才登记话题', async () => {
  const p = await setup()
  p.fieldInput('title', input('题＃'))
  p.blurField('title')
  await nextTick()
  assert.equal(p.native.title, '题＃')
  assert.equal(p.fields.title, '题＃')
  assert.deepEqual(p.selected.value.topics, [])
  p.fieldInput('body', input('前 # 后', 3))
  p.composing.add('body')
  p.fieldInput('body', input('前 #zhong 后', 8))
  assert.equal(p.finish(), false)
  assert.deepEqual(p.selected.value.topics, [])
  p.endComposition('body', input('前 #中文 后', 5))
  assert.equal(p.finish(), true)
  assert.deepEqual(p.selected.value.topics, ['#中文'])
  assert.equal(p.native.body, '前 #中文 后')
})
test('标题话题仍独立，正文删除保留其他来源，编辑话题时不改写正文原文', async () => {
  const p = await setup()
  p.fieldInput('title', input('题＃'))
  p.fieldInput('title', input('题＃中文'))
  p.fieldInput('title', input('题＃中文#'))
  await nextTick()
  assert.deepEqual(p.selected.value.topics, ['＃中文'])
  p.fieldInput('title', input('题#AI '))
  assert.equal(p.fields.title, '题')
  const pasted = '前#ＡＩ、#复习#自习 后'
  p.fieldInput('body', input(pasted))
  assert.deepEqual(p.selected.value, {
    topics: ['＃中文', '#AI', '#复习', '#自习'],
    titleTopics: ['＃中文', '#AI'],
  })
  p.begin('＃中文', '＃中文')
  p.topicInput(input('改名'))
  p.cancel()
  assert.equal(p.selected.value.topics[0], '＃中文')
  p.begin('#复习', '#复习')
  p.topicInput(input('读书 '))
  assert.equal(p.fields.body, pasted)
  p.fieldInput('body', input('前#自习 后'))
  assert.deepEqual(p.selected.value.topics, ['＃中文', '#AI', '#读书', '#自习'])
  p.remove('＃中文')
  assert.deepEqual(p.selected.value.titleTopics, ['#AI'])
})
test('点击添加可以直接登记话题，正文按文字保留并以码点识别合法话题', async () => {
  const p = await setup()
  p.begin('#')
  await nextTick()
  assert.equal(p.topicFocused.value, true)
  p.topicInput(input('校园'))
  p.finish()
  assert.deepEqual(p.selected.value.topics, ['#校园'])
  assert.equal(p.fields.body, '前后')
  const name = '𠮷'.repeat(20)
  p.fieldInput('body', input('前#' + name + ' 后'))
  assert.deepEqual(p.selected.value.topics, ['#校园', '#' + name])
  p.fieldInput('body', input('前#' + name + '超 后'))
  assert.deepEqual(p.selected.value.topics, ['#校园'])
  assert.equal(p.fields.body, '前#' + name + '超 后')
})
test('旧话题可以从正文恢复，明确空数组保留原文', () => {
  assert.deepEqual(editor.editableArticle('旧题 #题', '旧文 #文'), {
    title: '旧题',
    body: '旧文 #文',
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
test('三个编辑入口提交同一组件的正文和独立话题；故事继承标签只读', () => {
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

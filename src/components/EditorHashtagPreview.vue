<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { changeTopic, insertedSpan, parseTopicInsertion } from '@/utils/topic-editor'
import type { TopicField } from '@/utils/topic-editor'
import { topicCharacters } from '@/utils/topic-characters'

const pastedTopicGap = new RegExp(
  `^[ \\t\\u3000、]+(?=[#＃]${topicCharacters}{1,20}(?!${topicCharacters}))`,
  'u',
)
const topicNamePrefix = new RegExp(`^${topicCharacters}*`, 'u')
const markedTopicPrefix = new RegExp(`^([#＃]*)(${topicCharacters}*)`, 'u')

const props = defineProps<{
  idPrefix: string
  title?: string
  body: string
  topics?: string[]
  titleTopics?: string[]
  inheritedTopics?: string[]
  titleLabel?: string
  bodyLabel?: string
  titlePlaceholder?: string
  bodyPlaceholder: string
  bodyLimit?: number
  disabled?: boolean
}>()
const emit = defineEmits<{
  'update:title': [value: string]
  'update:body': [value: string]
  'update:topics': [value: string[]]
  'update:titleTopics': [value: string[]]
  'editing-change': [value: boolean]
}>()
type Edit = {
  mark: string
  value: string
  original?: string
  field?: TopicField
  at: number
  serial: number
}
type NativeInput = {
  detail?: { value?: string; cursor?: number; isComposing?: boolean; inputType?: string }
  target?: { value?: string }
  currentTarget?: { dataset?: { serial?: number | string } }
  isComposing?: boolean
  inputType?: string
  key?: string
}
const fields = reactive({ title: props.title ?? '', body: props.body })
const native = reactive({ ...fields })
const cursor = reactive({ title: -1, body: -1 })
const fieldRevision = { title: 0, body: 0 }
const focused = ref<TopicField | 'topic' | null>(null)
const composing = new Set<TopicField | 'topic'>()
const edit = ref<Edit | null>(null)
const hint = ref('')
let serial = 0
let blurredSerial = -1
const selected = ref({
  topics: [...(props.topics ?? [])],
  titleTopics: [...(props.titleTopics ?? [])],
})
watch(
  () => [props.topics, props.titleTopics] as const,
  ([topics, titleTopics]) => {
    selected.value = { topics: [...(topics ?? [])], titleTopics: [...(titleTopics ?? [])] }
  },
)
for (const field of ['title', 'body'] as const) {
  watch(
    () => props[field],
    (value) => {
      if (fields[field] === (value ?? '')) return
      fields[field] = native[field] = value ?? ''
      fieldRevision[field]++
    },
  )
}
const rows = computed(() => {
  const active = edit.value
  const rows = selected.value.topics.map((word) => ({
    key: word,
    word: active?.original === word ? '' : word,
  }))
  if (active && !active.original) rows.push({ key: 'draft-' + active.serial, word: '' })
  return rows
})
function selectTopic(old: string | undefined, word: string | undefined, field?: TopicField) {
  const result = changeTopic(selected.value, old, word, field)
  selected.value = result
  emit('update:topics', result.topics)
  emit('update:titleTopics', result.titleTopics)
}
function setField(field: TopicField, value: string, at: number, raw?: string) {
  fields[field] = value
  if (field === 'title') emit('update:title', value)
  else emit('update:body', value)
  cursor[field] = at
  const revision = ++fieldRevision[field]
  // textarea 的原生输入不会采用事件返回值。先同步原生文本，再发出清理后的值。
  if (raw !== undefined && raw !== value) {
    native[field] = raw
    void nextTick(() => {
      if (fieldRevision[field] === revision) native[field] = fields[field]
    })
  } else native[field] = value
}
function refocus(target: TopicField | 'topic', at = -1) {
  const sequence = serial
  focused.value = null
  if (target !== 'topic') cursor[target] = at
  void nextTick(() => {
    if (serial === sequence && (target !== 'topic' || edit.value)) focused.value = target
  })
}
function begin(word: string, field?: TopicField, at = 0, original?: string) {
  if (props.disabled) return
  edit.value = { mark: word[0]!, value: word.slice(1), field, at, original, serial: ++serial }
  emit('editing-change', true)
  hint.value = ''
  refocus('topic')
}
function apply(
  field: TopicField,
  prefix: string,
  inserted: string,
  suffix: string,
  complete: boolean,
  raw?: string,
  restore = true,
) {
  const { clean, words, pending } = parseTopicInsertion(inserted, complete)
  words.forEach((word) => selectTopic(undefined, word, field))
  const at = prefix.length + clean.length
  setField(field, prefix + clean + suffix, at, raw)
  if (pending) begin(pending, field, at)
  else if (restore) refocus(field, at)
}
const valueOf = (event: NativeInput) => event.detail?.value ?? event.target?.value ?? ''
const isComposing = (event: NativeInput) => event.isComposing || event.detail?.isComposing
const isPaste = (event: NativeInput) =>
  (event.inputType ?? event.detail?.inputType) === 'insertFromPaste'
function fieldInput(field: TopicField, rawEvent: unknown) {
  const event = rawEvent as NativeInput
  if (props.disabled || composing.has(field) || isComposing(event)) return
  const raw = valueOf(event)
  if (raw === fields[field]) return
  const { from, end, inserted } = insertedSpan(fields[field], raw, event.detail?.cursor)
  if (!/[#＃]/u.test(inserted)) {
    setField(field, raw, event.detail?.cursor ?? raw.length)
    return
  }
  finish()
  // 微信 input 没有 paste 类型时，一次收到带井号的整段文本也当作粘贴完成。
  apply(
    field,
    raw.slice(0, from),
    inserted,
    raw.slice(end),
    isPaste(event) || inserted.length > 1,
    raw,
  )
}
function complete(name: string, tail = '', restore = false, pasted = false) {
  const current = edit.value
  if (!current) return
  edit.value = null
  composing.delete('topic')
  emit('editing-change', false)
  serial++
  let literal = ''
  if (Array.from(name).length > 20) {
    if (current.field) literal = current.mark + name
    hint.value = current.field
      ? '话题超过 20 个字符，已保留为普通文字。'
      : '名称超过 20 个字符，已保留原话题。'
  } else if (name) {
    selectTopic(current.original, current.mark + name, current.field)
    hint.value = ''
    tail = pasted ? tail.replace(pastedTopicGap, '') : tail.replace(/^[ \t\u3000、]/u, '')
  }
  if (current.field) {
    const field = current.field
    const original = fields[field]
    const prefix = original.slice(0, current.at) + literal
    apply(
      field,
      prefix,
      field === 'title' ? tail.replace(/[\r\n]/gu, '') : tail,
      original.slice(current.at),
      pasted,
      undefined,
      restore,
    )
  }
}
function finish(restore = false, newline = false) {
  if (composing.size) return false
  const current = edit.value
  if (!current) return true
  const name = topicNamePrefix.exec(current.value)![0]
  complete(
    name,
    current.value.slice(name.length) + (newline && current.field === 'body' ? '\n' : ''),
    restore,
  )
  return true
}
function cancel() {
  const current = edit.value
  if (!current) return
  edit.value = null
  composing.delete('topic')
  serial++
  emit('editing-change', false)
  hint.value = ''
  if (current.field) refocus(current.field, current.at)
}
function matchesEdit(event: NativeInput) {
  const id = event.currentTarget?.dataset?.serial
  return edit.value && (id === undefined || Number(id) === edit.value.serial)
}
function topicInput(rawEvent: unknown) {
  const event = rawEvent as NativeInput
  const current = edit.value
  if (!current || !matchesEdit(event) || props.disabled) return
  const old = current.value
  const raw = valueOf(event)
  current.value = raw
  if (isComposing(event) || composing.has('topic')) return
  const match = markedTopicPrefix.exec(raw)!
  const marks = match[1]!
  const name = match[2]!
  if (marks) current.mark = marks.slice(-1)
  current.value = name
  const tail = raw.slice(match[0].length)
  const pasted = isPaste(event) || (raw.length - old.length > 1 && /[#＃]/u.test(raw))
  if (tail || pasted) complete(name, tail, true, pasted)
  else hint.value = Array.from(name).length > 20 ? '话题名称最多 20 个字符，可继续修改。' : ''
}
function endComposition(target: TopicField | 'topic', rawEvent: unknown) {
  const event = rawEvent as NativeInput
  composing.delete(target)
  if (target === 'topic') {
    const wasBlurred = edit.value?.serial === blurredSerial
    topicInput(event)
    if (wasBlurred) finish()
  } else fieldInput(target, event)
}
function blurTopic(rawEvent: unknown) {
  const event = rawEvent as NativeInput
  if (!matchesEdit(event)) return
  const current = edit.value
  if (current && composing.has('topic')) blurredSerial = current.serial
  // 允许同一轮点击先处理完成/取消/其他话题；旧控件的失焦不会结束新话题。
  globalThis.setTimeout(() => {
    if (current && edit.value === current) finish()
  }, 80)
}
function editExisting(word: string) {
  if (!finish()) return
  begin(word, undefined, 0, word)
}
function remove(word: string) {
  if (props.disabled || !finish()) return
  selectTopic(word, undefined)
}
function keydown(rawEvent: unknown) {
  const event = rawEvent as NativeInput
  if (isComposing(event) || composing.has('topic')) return
  if (event.key === 'Escape' || (event.key === 'Backspace' && !edit.value?.value)) cancel()
}
defineExpose({ finish })
</script>
<template>
  <view class="editor-topics">
    <template v-if="title !== undefined">
      <label :for="idPrefix + '-title'" class="ui-label">{{ titleLabel || '标题' }}</label>
      <input
        :id="idPrefix + '-title'"
        :value="native.title"
        class="ui-input"
        :focus="focused === 'title'"
        :cursor="cursor.title"
        :maxlength="-1"
        :disabled="disabled"
        :placeholder="titlePlaceholder"
        placeholder-class="field-placeholder"
        :ignore-composition-event="false"
        @compositionstart="composing.add('title')"
        @compositionend="endComposition('title', $event)"
        @input="fieldInput('title', $event)"
      />
      <text class="editor-count">{{ Array.from(fields.title).length }} / 40</text>
    </template>
    <slot />
    <label :for="idPrefix + '-body'" class="ui-label">{{ bodyLabel || '正文' }}</label>
    <textarea
      :id="idPrefix + '-body'"
      :value="native.body"
      class="ui-textarea"
      :cursor="cursor.body"
      :focus="focused === 'body'"
      :maxlength="-1"
      :disabled="disabled"
      :placeholder="bodyPlaceholder"
      placeholder-class="field-placeholder"
      :ignore-composition-event="false"
      @compositionstart="composing.add('body')"
      @compositionend="endComposition('body', $event)"
      @input="fieldInput('body', $event)"
    />
    <text v-if="bodyLimit" class="editor-count"
      >{{ Array.from(fields.body).length }} / {{ bodyLimit }}</text
    >
    <text class="topic-caption">话题</text>
    <view v-if="rows.length" class="topic-list">
      <template v-for="row in rows" :key="row.key">
        <view v-if="row.word" class="topic-item">
          <button
            class="topic-name"
            :aria-label="'修改话题 ' + row.word"
            :disabled="disabled"
            @tap="editExisting(row.word)"
          >
            <text class="topic-label">{{ row.word }}</text>
          </button>
          <button
            class="topic-remove"
            :aria-label="'删除话题 ' + row.word"
            :disabled="disabled"
            @tap="remove(row.word)"
          >
            ×
          </button>
        </view>
        <view v-else-if="edit" class="topic-item topic-active">
          <text aria-hidden="true">{{ edit.mark }}</text>
          <input
            :data-serial="edit.serial"
            class="topic-input"
            :aria-label="edit.original ? '修改话题名称' : '输入话题名称'"
            :value="edit.value"
            :focus="focused === 'topic'"
            :selection-start="edit.original ? 0 : -1"
            :selection-end="edit.original ? edit.original.length - 1 : -1"
            :disabled="disabled"
            :maxlength="-1"
            :ignore-composition-event="false"
            confirm-type="done"
            placeholder="话题名称"
            @compositionstart="composing.add('topic')"
            @compositionend="endComposition('topic', $event)"
            @input="topicInput"
            @confirm="finish(true, true)"
            @blur="blurTopic"
            @keydown="keydown"
          />
          <button
            class="topic-name"
            :disabled="disabled"
            aria-label="确认话题名称"
            @tap="finish(true)"
          >
            完成
          </button>
          <button class="topic-remove" :disabled="disabled" aria-label="取消编辑话题" @tap="cancel">
            取消
          </button>
        </view>
      </template>
    </view>
    <text v-else class="topic-hint">输入 # 加话题名称</text>
    <text v-if="hint" class="topic-hint" role="status">{{ hint }}</text>
    <view v-if="inheritedTopics?.length" class="inherited-topics"
      ><text class="topic-caption">来自心愿标题</text
      ><text v-for="word in inheritedTopics" :key="word" class="inherited-word">{{
        word
      }}</text></view
    >
  </view>
</template>
<style scoped>
.editor-topics {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  min-width: 0;
}
.ui-input,
.ui-textarea {
  width: 100%;
  box-sizing: border-box;
}
.editor-count,
.topic-hint {
  color: var(--theme-muted);
  font-size: 24rpx;
  line-height: 1.5;
}
.editor-count {
  align-self: flex-end;
}
.topic-caption {
  font-size: 26rpx;
  font-weight: 600;
  color: var(--theme-ink);
}
.topic-list,
.inherited-topics {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8rpx;
}
.topic-item {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
  color: var(--theme-teal);
}
.topic-label {
  display: inline-block;
  box-sizing: border-box;
  max-width: 100%;
  margin: 0;
  padding: 4rpx 16rpx;
  color: var(--theme-teal);
  background: var(--theme-mint);
  border-radius: 20rpx;
  font-size: 24rpx;
  line-height: 1.5;
  word-break: break-all;
}
.topic-name,
.topic-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  margin: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  border: 0;
  font-size: 26rpx;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.topic-name::after,
.topic-remove::after {
  border: 0;
}
.topic-active {
  padding: 0 12rpx;
  background: var(--theme-mint);
  border-radius: 20rpx;
  width: auto;
  max-width: 100%;
}
.topic-active > text {
  display: inline;
  margin: 0;
}
.topic-active .topic-input {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--theme-teal);
  background: transparent;
  min-width: 0;
  width: 220rpx;
  flex: 1 1 220rpx;
  height: 44px;
  font-size: 28rpx;
}
.inherited-word {
  color: var(--theme-muted);
  font-size: 24rpx;
}
</style>

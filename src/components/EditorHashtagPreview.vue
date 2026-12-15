<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import {
  changeBodyTopics,
  changeTopic,
  insertedSpan,
  parseTopicInsertion,
} from '@/utils/topic-editor'
import type { TopicField, TopicSelection } from '@/utils/topic-editor'
import { topicCharacters } from '@/utils/topic-characters'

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
const visible = { ...fields }
const native = reactive({ ...fields })
const cursor = reactive({ title: -1, body: -1 })
const fieldRevision = { title: 0, body: 0 }
const topicFocused = ref(false)
const inline = reactive<Partial<Record<TopicField, { from: number; end: number }>>>({})
const inlineHint = computed(() =>
  (['title', 'body'] as const).some((field) => {
    const span = inline[field]
    return span && Array.from(visible[field].slice(span.from + 1, span.end)).length > 20
  })
    ? '话题名称最多 20 个字符，可继续修改。'
    : '',
)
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
      delete inline[field]
      fields[field] = visible[field] = native[field] = value ?? ''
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
function updateSelection(result: TopicSelection) {
  if (selected.value === result) return
  selected.value = result
  emit('update:topics', result.topics)
  emit('update:titleTopics', result.titleTopics)
}
function selectTopic(old: string | undefined, word: string | undefined, field?: TopicField) {
  updateSelection(changeTopic(selected.value, old, word, field))
}
function setField(field: TopicField, value: string, display: string, raw: string, at: number) {
  fields[field] = value
  visible[field] = display
  if (field === 'title') emit('update:title', value)
  else emit('update:body', value)
  const revision = ++fieldRevision[field]
  native[field] = raw
  // textarea 不采用事件返回值。只有确认话题需要改写原生文本和光标。
  if (raw !== display) {
    cursor[field] = -1
    void nextTick(() => {
      if (fieldRevision[field] !== revision) return
      native[field] = display
      cursor[field] = at
    })
  }
}
function begin(word: string, original?: string) {
  if (props.disabled || !finish()) return
  const current = ++serial
  edit.value = { mark: word[0]!, value: word.slice(1), original, serial: current }
  emit('editing-change', true)
  hint.value = ''
  topicFocused.value = false
  void nextTick(() => {
    if (edit.value?.serial === current) topicFocused.value = true
  })
}
const valueOf = (event: NativeInput) => event.detail?.value ?? event.target?.value ?? ''
const isComposing = (event: NativeInput) => event.isComposing || event.detail?.isComposing
const isPaste = (event: NativeInput) =>
  (event.inputType ?? event.detail?.inputType) === 'insertFromPaste'
function fieldInput(field: TopicField, rawEvent: unknown, fromComposition = false) {
  const event = rawEvent as NativeInput
  if (props.disabled || composing.has(field) || isComposing(event)) return
  const raw = valueOf(event)
  const previous = visible[field]
  if (raw === previous) return
  if (field === 'body') {
    updateSelection(changeBodyTopics(selected.value, previous, raw))
    setField(field, raw, raw, raw, -1)
    return
  }
  let { from, end } = insertedSpan(previous, raw, event.detail?.cursor)
  let value = raw
  const span = inline[field]
  if (span) {
    const delta = raw.length - previous.length
    if (end - delta < span.from || from > span.end) {
      // 光标移到旧话题之外再输入时，先处理旧话题，再识别本次输入。
      const start = span.from + (from < span.from ? delta : 0)
      const stop = start + span.end - span.from
      const { clean, words } = parseTopicInsertion(raw.slice(start, stop), true)
      words.forEach((word) => selectTopic(undefined, word, field))
      value = raw.slice(0, start) + clean + raw.slice(stop)
      if (stop <= from) {
        const removed = stop - start - clean.length
        from -= removed
        end -= removed
      }
    } else {
      from = Math.min(from, span.from)
      end = Math.max(end, span.end + delta)
    }
  }
  const inserted = value.slice(from, end)
  // 微信可能省略粘贴事件类型。中文候选上屏后仍允许继续输入话题。
  const pasted = isPaste(event) || (!span && !fromComposition && inserted.length > 1)
  const { clean, words, pending } = parseTopicInsertion(inserted, pasted, !!span && !pasted)
  words.forEach((word) => selectTopic(undefined, word, field))
  const prefix = value.slice(0, from) + clean
  const suffix = value.slice(end)
  if (pending) inline[field] = { from: prefix.length, end: prefix.length + pending.length }
  else delete inline[field]
  setField(field, prefix + suffix, prefix + pending + suffix, raw, prefix.length + pending.length)
}
function finishInline(field: TopicField) {
  const span = inline[field]
  if (!span || composing.has(field)) return
  delete inline[field]
  const raw = visible[field]
  const { clean, words } = parseTopicInsertion(raw.slice(span.from, span.end), true)
  words.forEach((word) => selectTopic(undefined, word, field))
  const value = raw.slice(0, span.from) + clean + raw.slice(span.end)
  setField(field, value, value, raw, span.from + clean.length)
}
function complete(name: string) {
  const current = edit.value
  if (!current) return
  edit.value = null
  topicFocused.value = false
  composing.delete('topic')
  emit('editing-change', false)
  if (Array.from(name).length > 20) {
    hint.value = current.original ? '名称超过 20 个字符，已保留原话题。' : '名称超过 20 个字符。'
  } else {
    if (name) selectTopic(current.original, current.mark + name)
    hint.value = ''
  }
}
function finish() {
  if (composing.size) return false
  finishInline('title')
  if (edit.value) complete(topicNamePrefix.exec(edit.value.value)![0])
  return true
}
function cancel() {
  edit.value = null
  topicFocused.value = false
  composing.delete('topic')
  emit('editing-change', false)
  hint.value = ''
}
function matchesEdit(event: NativeInput) {
  const id = event.currentTarget?.dataset?.serial
  return edit.value && (id === undefined || Number(id) === edit.value.serial)
}
function topicInput(rawEvent: unknown) {
  const event = rawEvent as NativeInput
  const current = edit.value
  if (!current || !matchesEdit(event) || props.disabled) return
  const raw = valueOf(event)
  current.value = raw
  if (isComposing(event) || composing.has('topic')) return
  const match = markedTopicPrefix.exec(raw)!
  const marks = match[1]!
  const name = match[2]!
  if (marks) current.mark = marks.slice(-1)
  current.value = name
  const tail = raw.slice(match[0].length)
  if (tail) complete(name)
  else hint.value = Array.from(name).length > 20 ? '话题名称最多 20 个字符，可继续修改。' : ''
}
function endComposition(target: TopicField | 'topic', rawEvent: unknown) {
  const event = rawEvent as NativeInput
  composing.delete(target)
  if (target === 'topic') {
    const wasBlurred = edit.value?.serial === blurredSerial
    topicInput(event)
    if (wasBlurred) finish()
  } else {
    fieldInput(target, event, true)
    if (blurredFields.delete(target)) finishInline(target)
  }
}
const blurredFields = new Set<TopicField>()
function blurField(field: TopicField) {
  if (composing.has(field)) blurredFields.add(field)
  else finishInline(field)
}
function startComposition(field: TopicField) {
  blurredFields.delete(field)
  composing.add(field)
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
        :cursor="cursor.title"
        :maxlength="-1"
        :disabled="disabled"
        :placeholder="titlePlaceholder"
        placeholder-class="field-placeholder"
        :ignore-composition-event="false"
        @compositionstart="startComposition('title')"
        @compositionend="endComposition('title', $event)"
        @input="fieldInput('title', $event)"
        @blur="blurField('title')"
        @confirm="finishInline('title')"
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
      :maxlength="-1"
      :disabled="disabled"
      :placeholder="bodyPlaceholder"
      placeholder-class="field-placeholder"
      :ignore-composition-event="false"
      @compositionstart="startComposition('body')"
      @compositionend="endComposition('body', $event)"
      @input="fieldInput('body', $event)"
    />
    <text v-if="bodyLimit" class="editor-count"
      >{{ Array.from(fields.body).length }} / {{ bodyLimit }}</text
    >
    <view class="topic-heading">
      <text class="topic-caption">话题</text>
      <button v-if="!edit" class="topic-name topic-add" :disabled="disabled" @tap="begin('#')">
        # 添加话题
      </button>
    </view>
    <view v-if="rows.length" class="topic-list">
      <template v-for="row in rows" :key="row.key">
        <view v-if="row.word" class="topic-item">
          <button
            class="topic-name"
            :aria-label="'修改话题 ' + row.word"
            :disabled="disabled"
            @tap="begin(row.word, row.word)"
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
            :focus="topicFocused"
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
            @confirm="finish()"
            @blur="blurTopic"
            @keydown="keydown"
          />
          <button class="topic-name" :disabled="disabled" aria-label="确认话题名称" @tap="finish()">
            完成
          </button>
          <button class="topic-remove" :disabled="disabled" aria-label="取消编辑话题" @tap="cancel">
            取消
          </button>
        </view>
      </template>
    </view>
    <text v-if="inlineHint || hint" class="topic-hint" role="status">{{ inlineHint || hint }}</text>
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
.topic-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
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
.topic-add {
  color: var(--theme-teal);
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

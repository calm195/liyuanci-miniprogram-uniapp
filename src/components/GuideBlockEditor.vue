<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { guideText } from '@/utils/guide-markdown'
import {
  guideRowFormat,
  guideRowInput,
  guideRowOffset,
  sliceGuideSpans,
  type GuideEditorRow,
  type GuideEditorSelection,
  type GuideEditorStyle,
} from '@/utils/guide-block-editor'

const props = defineProps<{
  rows: GuideEditorRow[]
  paths: Record<string, string>
  disabled: boolean
  undoable: boolean
  redoable: boolean
  issueIndex?: number
}>()
const emit = defineEmits<{
  change: [rows: GuideEditorRow[], selection: GuideEditorSelection, group?: string]
  insert: [selection: GuideEditorSelection]
  replace: [key: string]
  remove: [key: string]
  range: [first: string, last: string, value: string]
  preview: [selection?: GuideEditorSelection]
  undo: []
  redo: []
}>()
const tools: { value: GuideEditorStyle; label: string }[] = [
  { value: 'body', label: '正文' },
  { value: 'h2', label: '小标题' },
  { value: 'h3', label: '子标题' },
  { value: 'bold', label: '加粗' },
  { value: 'quote', label: '引用' },
  { value: 'ordered', label: '步骤' },
  { value: 'unordered', label: '清单' },
  { value: 'clear', label: '清除格式' },
]
const active = ref<GuideEditorSelection>()
const focused = ref('')
const keyboardHeight = ref(0)
const updateKeyboard = ({ height }: { height: number }) => {
  keyboardHeight.value = height
}
onMounted(() => uni.onKeyboardHeightChange?.(updateKeyboard))
onUnmounted(() => uni.offKeyboardHeightChange?.(updateKeyboard))
const focus = ref(false)
const rangeFirst = ref('')
const rangeLast = ref('')
const rangeValue = ref('')
const rangeMode = ref(false)
const isRange = (key: string) => key === rangeFirst.value || key === rangeLast.value
const row = computed(
  () =>
    props.rows.find((row) => row.key === active.value?.key) ?? props.rows[props.rows.length - 1],
)
const activeStyles = computed(() => {
  const block = row.value?.block
  if (!block || block.type === 'image') return []
  const styles: GuideEditorStyle[] = []
  if (block.type === 'heading') styles.push(block.level === 2 ? 'h2' : 'h3')
  else if (block.type === 'list_item') styles.push(block.ordered ? 'ordered' : 'unordered')
  else styles.push(block.type === 'quote' ? 'quote' : 'body')
  const selection = active.value
  if ('spans' in block) {
    const spans =
      selection && selection.start < selection.end
        ? sliceGuideSpans(block.spans, selection.start, selection.end)
        : block.spans
    if (spans.length && spans.every((span) => span.bold)) styles.push('bold')
  }
  return styles
})
let serial = 0
let captured: Promise<GuideEditorSelection | undefined> | undefined
let settle: (() => void) | undefined
const nativeInput = new Map<string, string>()
type NativeText = { detail: { value: string; cursor?: number } }

// 小程序菜单触发的 tap 可能先于 native blur。保存等待当前输入框最后一次回传。
async function flush() {
  if (!focused.value) return true
  return new Promise<boolean>((resolve) => {
    const timer = globalThis.setTimeout(() => {
      settle = undefined
      resolve(false)
    }, 500)
    settle = () => {
      globalThis.clearTimeout(timer)
      settle = undefined
      resolve(true)
    }
    focus.value = false
    uni.hideKeyboard()
  })
}
function select(key: string) {
  if (props.disabled) return
  if (rangeMode.value) {
    if (!rangeFirst.value || rangeLast.value) {
      rangeFirst.value = key
      rangeLast.value = ''
    } else rangeLast.value = key
    return
  }
  const item = props.rows.find((candidate) => candidate.key === key)
  if (!item || item.block.type === 'image') return
  const cursor = guideText(item.block).length
  restore({ key, start: cursor, end: cursor })
}
function restore(selection?: GuideEditorSelection) {
  if (!selection) return
  const target = props.rows.find((row) => row.key === selection.key)
  if (!target || target.block.type === 'image') return
  const text = guideText(target.block)
  active.value = {
    key: selection.key,
    start: guideRowOffset(text, selection.start),
    end: guideRowOffset(text, selection.end, selection.start !== selection.end),
  }
  focus.value = false
  void nextTick(() => {
    if (!props.disabled && active.value?.key === selection.key) focus.value = true
  })
}
function snapshot() {
  return active.value ? { ...active.value } : undefined
}
function capture() {
  const fallback = snapshot()
  captured =
    focused.value && fallback && uni.getSelectedTextRange
      ? uni.getSelectedTextRange().then(
          ({ start, end }) =>
            typeof start === 'number' && typeof end === 'number' && start >= 0 && end >= start
              ? { key: fallback.key, start, end }
              : fallback,
          () => fallback,
        )
      : Promise.resolve(fallback)
}
async function takeSelection() {
  const selected = await captured
  captured = undefined
  return selected ?? snapshot()
}
function write(key: string, raw: unknown, blur = false) {
  const event = raw as NativeText
  const index = props.rows.findIndex((item) => item.key === key)
  const block = props.rows[index]?.block
  if (!block || block.type === 'image') return
  const value = event.detail.value
  const cursor = Math.max(0, event.detail.cursor ?? value.length)
  const echoed = blur && nativeInput.get(key) === value
  if (blur) nativeInput.delete(key)
  else nativeInput.set(key, value)
  if (!echoed && value !== guideText(block)) {
    const next = guideRowInput(block, value)
    const replacements = next.map((item, i) => ({
      key: i === 0 ? key : key + '-' + ++serial,
      block: item,
    }))
    const selection = {
      key: replacements[replacements.length - 1]!.key,
      start: cursor - (value.lastIndexOf('\n', cursor - 1) + 1),
      end: cursor - (value.lastIndexOf('\n', cursor - 1) + 1),
    }
    emit(
      'change',
      [...props.rows.slice(0, index), ...replacements, ...props.rows.slice(index + 1)],
      selection,
      next.length === 1 ? key : undefined,
    )
    if (next.length > 1 && !blur) restore(selection)
  }
  if (active.value?.key === key) active.value = { key, start: cursor, end: cursor }
  if (blur) {
    if (focused.value === key) focused.value = ''
    if (active.value?.key === key) focus.value = false
    settle?.()
  }
}

async function format(style: GuideEditorStyle) {
  const selection = await takeSelection()
  // 排版只改变当前块的样式。若原生 blur 稍后补回文本，按新样式继续处理该事件。
  const previous = props.rows.find((row) => row.key === selection?.key) ?? row.value
  if (!previous || previous.block.type === 'image' || props.disabled) return
  const selected =
    selection?.key === previous.key ? selection : { key: previous.key, start: 0, end: 0 }
  const block = guideRowFormat(previous.block, style, selected.start, selected.end)
  emit(
    'change',
    props.rows.map((item) => (item.key === previous.key ? { ...item, block } : item)),
    selected,
  )
  restore(selected)
}
async function insertion() {
  const selection = await takeSelection()
  if (!(await flush())) return
  const previous = selection ? props.rows.find((row) => row.key === selection.key) : row.value
  if (!previous || props.disabled) return
  const size = guideText(previous.block).length
  emit('insert', selection ?? { key: previous.key, start: size, end: size })
}
function caption(key: string, raw: unknown) {
  const event = raw as NativeText
  const selection = snapshot() ?? { key, start: 0, end: 0 }
  emit(
    'change',
    props.rows.map((item) =>
      item.key === key && item.block.type === 'image'
        ? { ...item, block: { ...item.block, caption: event.detail.value } }
        : item,
    ),
    selection,
    key,
  )
}
function captionBlur(key: string, event: unknown) {
  caption(key, event)
  if (focused.value === key) focused.value = ''
  settle?.()
}
async function preview() {
  const selection = await takeSelection()
  if (await flush()) emit('preview', selection ?? snapshot())
  else uni.$emit('app:notice', { message: '输入尚未同步，请收起键盘后重试。', kind: 'warning' })
}
function rangeInput(event: unknown) {
  rangeValue.value = (event as NativeText).detail.value
}
function rangeBlur(event: unknown) {
  rangeInput(event)
  focused.value = ''
  settle?.()
}
function range() {
  rangeMode.value = !rangeMode.value
  rangeFirst.value = ''
  rangeLast.value = ''
  rangeValue.value = ''
}
async function replaceRange() {
  if (!rangeFirst.value || props.disabled) return
  if (!(await flush())) {
    uni.$emit('app:notice', { message: '输入尚未同步，请收起键盘后重试。', kind: 'warning' })
    return
  }
  if (!rangeMode.value || !rangeFirst.value || props.disabled) return
  emit('range', rangeFirst.value, rangeLast.value || rangeFirst.value, rangeValue.value)
}
defineExpose({
  flush,
  restore,
  snapshot,
  preview,
  capture,
  stopRange: () => {
    if (rangeMode.value) range()
  },
})
</script>

<template>
  <view class="block-editor">
    <scroll-view
      class="block-toolbar"
      :class="{ 'block-toolbar-keyboard': focused && keyboardHeight > 0 && !disabled }"
      :style="
        focused && keyboardHeight > 0 && !disabled ? { bottom: keyboardHeight + 'px' } : undefined
      "
      scroll-x
    >
      <view class="block-tools">
        <button
          class="block-tool"
          :disabled="disabled || rangeMode"
          @touchstart="capture"
          @click="insertion"
        >
          插图
        </button>
        <button
          v-for="tool in tools"
          :key="tool.value"
          class="block-tool"
          :class="{ 'block-tool-active': activeStyles.includes(tool.value) }"
          :disabled="disabled || rangeMode"
          @touchstart="capture"
          @click="format(tool.value)"
        >
          {{ tool.label }}
        </button>
        <button class="block-tool" :disabled="disabled || !undoable" @click="emit('undo')">
          撤销
        </button>
        <button class="block-tool" :disabled="disabled || !redoable" @click="emit('redo')">
          重做
        </button>
        <button class="block-tool" :disabled="disabled" @click="range">
          {{ rangeMode ? '取消选段' : '选段' }}
        </button>
        <button class="block-tool" @touchstart="capture" @click="preview">预览</button>
      </view>
    </scroll-view>
    <view v-if="rangeMode" class="block-range">
      <text class="ui-meta">依次点选起始与结束块，输入替换文字。留空可移除选中的块。</text>
      <textarea
        class="ui-input block-textarea"
        :maxlength="-1"
        auto-height
        :value="rangeValue"
        placeholder="替换文字"
        @focus="focused = 'range'"
        @input="rangeInput"
        @blur="rangeBlur"
      />
      <button class="ui-button" :disabled="!rangeFirst || disabled" @click="replaceRange">
        确认替换所选块
      </button>
    </view>
    <view
      v-for="(item, index) in rows"
      :id="'guide-body-' + index"
      :key="item.key"
      class="edit-block"
      :class="{
        'block-issue': issueIndex === index,
        'block-selected': isRange(item.key),
        'edit-quote': item.block.type === 'quote',
      }"
    >
      <view v-if="item.block.type === 'image'" class="edit-figure" @click="select(item.key)">
        <image
          v-if="paths[item.block.image_id]"
          :src="paths[item.block.image_id]"
          class="edit-photo"
          mode="widthFix"
        />
        <text v-else class="ui-meta">配图暂不可查看</text>
        <input
          class="ui-input"
          aria-label="插图说明"
          placeholder="填写图片说明（可选）"
          :value="item.block.caption"
          :maxlength="-1"
          :disabled="disabled || rangeMode"
          @focus="focused = item.key"
          @input="caption(item.key, $event)"
          @blur="captionBlur(item.key, $event)"
        />
        <view class="edit-image-actions">
          <button
            class="block-tool"
            :disabled="disabled || rangeMode"
            @click.stop="emit('replace', item.key)"
          >
            更换这一处
          </button>
          <button
            class="block-tool"
            :disabled="disabled || rangeMode"
            @click.stop="emit('remove', item.key)"
          >
            移除这一处
          </button>
        </view>
      </view>
      <view
        v-else
        class="edit-text"
        :class="{
          'edit-h2': item.block.type === 'heading' && item.block.level === 2,
          'edit-h3': item.block.type === 'heading' && item.block.level === 3,
        }"
      >
        <text v-if="item.block.type === 'list_item'" class="edit-list-mark">{{
          item.block.ordered ? item.block.number + '.' : '•'
        }}</text>
        <textarea
          v-if="active?.key === item.key && (focus || focused === item.key) && !rangeMode"
          class="block-textarea"
          aria-label="攻略正文"
          placeholder="写下你想分享的经验"
          :value="guideText(item.block)"
          :focus="focus"
          :selection-start="active.start"
          :selection-end="active.end"
          :disabled="disabled"
          :maxlength="-1"
          auto-height
          :show-confirm-bar="false"
          @focus="focused = item.key"
          @input="write(item.key, $event)"
          @blur="write(item.key, $event, true)"
        />
        <view v-else class="block-copy" @click="select(item.key)">
          <text v-if="'spans' in item.block" class="block-display"
            ><text
              v-for="(span, i) in item.block.spans"
              :key="i"
              :class="{ 'edit-bold': span.bold }"
              >{{ span.text }}</text
            ></text
          >
          <text v-else class="ui-meta">{{
            index === 0 && rows.length === 1 ? '写下你想分享的经验' : ' '
          }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
:host {
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}

.block-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10rpx;
  width: 100%;
  min-width: 0;
}
.block-toolbar {
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  white-space: nowrap;
  border-bottom: 1rpx solid var(--theme-line);
}
.block-toolbar-keyboard {
  position: fixed;
  z-index: 20;
  right: 0;
  left: 0;
  padding: 0 16rpx;
  background: var(--theme-surface);
  box-shadow: 0 -2rpx 12rpx rgba(0, 0, 0, 0.1);
}
.block-tools,
.edit-image-actions {
  display: inline-flex;
  gap: 8rpx;
  padding: 8rpx 0;
}
.block-tool {
  margin: 0;
  padding: 2rpx 16rpx;
  min-width: 44px;
  min-height: 44px;
  color: var(--theme-teal);
  background: var(--theme-mint);
  font-size: 26rpx;
  line-height: 44px;
  border-radius: 12rpx;
}
.block-tool::after {
  border: 0;
}
.block-tool.block-tool-active {
  box-shadow: inset 0 0 0 2rpx var(--theme-teal);
  font-weight: 700;
}
.block-tool[disabled] {
  opacity: 0.55;
}
.block-range,
.edit-figure {
  display: grid;
  gap: 10rpx;
}
.edit-block {
  padding: 4rpx 8rpx;
  border: 1rpx solid transparent;
  border-radius: 12rpx;
}
.block-selected,
.block-issue {
  border-color: var(--theme-teal);
  background: var(--theme-mint);
}
.edit-text {
  display: flex;
  min-width: 0;
  gap: 10rpx;
  font-size: 30rpx;
  line-height: 1.8;
}
.edit-quote {
  background: var(--theme-mint);
  border-left: 6rpx solid var(--theme-teal);
}
.edit-h2 {
  font-size: 36rpx;
  font-weight: 700;
}
.edit-h3 {
  font-size: 32rpx;
  font-weight: 700;
}
.edit-bold {
  font-weight: 700;
}
.edit-list-mark {
  color: var(--theme-teal);
}
.block-textarea,
.block-copy {
  flex: 1;
  width: 0;
  min-width: 0;
  min-height: 72rpx;
  box-sizing: border-box;
  color: var(--theme-ink);
  font-size: inherit;
  line-height: inherit;
}
.block-display {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.edit-photo {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 16rpx;
}
</style>

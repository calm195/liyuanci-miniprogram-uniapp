<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    title: string
    expanded: boolean
    editable?: boolean
    disabled?: boolean
    submitDisabled?: boolean
    loading?: boolean
    submitLabel?: string
    identityLabel?: string
    maxlength?: number
    countLimit?: number
    focus?: boolean
    canCancel?: boolean
    cancelDisabled?: boolean
  }>(),
  {
    editable: true,
    submitDisabled: undefined,
    cancelDisabled: undefined,
    submitLabel: '发送',
    identityLabel: '',
    maxlength: -1,
    countLimit: 500,
  },
)
const emit = defineEmits<{
  'update:modelValue': [value: string]
  close: []
  submit: []
  cancel: []
}>()
const keyboardHeight = ref(0)
function keyboardChanged(event: { detail?: { height?: number } }) {
  keyboardHeight.value = props.expanded ? Math.max(0, Number(event.detail?.height) || 0) : 0
}
watch(
  () => props.expanded,
  (open) => {
    if (!open) keyboardHeight.value = 0
  },
)
const characterCount = computed(() => Array.from(props.modelValue).length)
const submitLocked = computed(
  () =>
    (props.submitDisabled ?? props.disabled) ||
    (!props.disabled && (!props.modelValue.trim() || characterCount.value > props.countLimit)),
)
const cancelLocked = computed(() => props.cancelDisabled ?? props.disabled)

function input(event: unknown) {
  if (!props.editable || props.disabled) return
  const source = event as { detail?: { value?: unknown }; target?: { value?: unknown } } | null
  const value = source?.detail?.value ?? source?.target?.value
  if (typeof value === 'string') emit('update:modelValue', value)
}
function close() {
  keyboardHeight.value = 0
  emit('close')
}
function submit() {
  // 输入锁定与原请求重试独立，由业务层分别控制。
  if (props.editable && !submitLocked.value) emit('submit')
}
function cancel() {
  if (props.canCancel && !cancelLocked.value) emit('cancel')
}
</script>

<template>
  <view v-if="expanded" class="comment-composer-mask" @touchmove.stop.prevent @click="close" />
  <view
    v-show="expanded"
    role="dialog"
    aria-modal="true"
    :style="{ '--composer-keyboard': keyboardHeight + 'px' }"
    :aria-label="title"
    class="comment-composer-panel"
    :class="{ 'comment-composer-panel-hidden': !expanded }"
  >
    <view class="comment-composer-heading">
      <text class="comment-composer-title">{{ title }}</text>
      <button class="comment-composer-close" aria-label="收起回复编辑框" @click="close">×</button>
    </view>
    <scroll-view scroll-y class="comment-composer-scroll" :show-scrollbar="false" :enhanced="true">
      <view class="comment-composer-body">
        <view v-if="$slots.context" class="comment-composer-context"><slot name="context" /></view>
        <textarea
          v-if="editable"
          class="comment-composer-input"
          :value="modelValue"
          :maxlength="maxlength"
          :disabled="disabled"
          fixed
          :adjust-position="false"
          :focus="expanded && focus"
          placeholder="善意表达，认真回应…"
          placeholder-class="field-placeholder"
          aria-label="回复内容"
          @keyboardheightchange="keyboardChanged"
          @input="input"
        />
        <slot name="identity" />
        <view v-if="$slots.feedback" class="comment-composer-feedback"
          ><slot name="feedback"
        /></view>
      </view>
    </scroll-view>
    <view v-if="editable || canCancel" class="comment-composer-footer">
      <view v-if="editable" class="comment-composer-meta">
        <text v-if="identityLabel" class="comment-composer-identity">{{ identityLabel }}</text>
        <text class="comment-composer-count">{{ characterCount }} / {{ countLimit }}</text>
      </view>
      <view class="comment-composer-actions">
        <slot name="actions" />
        <button
          v-if="canCancel"
          class="comment-composer-cancel"
          :disabled="cancelLocked"
          @click="cancel"
        >
          取消编辑
        </button>
        <button
          v-if="editable"
          class="comment-composer-submit"
          :disabled="submitLocked"
          :loading="loading"
          @click="submit"
        >
          <image
            v-if="!disabled"
            src="/static/icons/send.svg"
            class="send-icon"
            aria-hidden="true"
            mode="aspectFit"
          />
          <text>{{ submitLabel }}</text>
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.comment-composer-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1190;
  background: rgb(9 23 39 / 38%);
}
.comment-composer-panel {
  display: flex;
  flex-direction: column;
  position: fixed;
  z-index: 1191;
  bottom: var(--composer-keyboard, 0px);
  left: 0;
  right: 0;
  min-width: 0;
  box-sizing: border-box;
  padding: 10rpx 34rpx calc(16rpx + env(safe-area-inset-bottom));
  border-radius: 44rpx 44rpx 0 0;
  background: var(--theme-surface);
  box-shadow: 0 -16rpx 64rpx #0d29401b;
}
.comment-composer-scroll {
  max-height: calc(100vh - var(--composer-keyboard, 0px) - 166px - env(safe-area-inset-bottom));
  min-height: 60px;
  overflow-y: auto;
}
.comment-composer-body {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  padding: 4rpx 0 8rpx;
  min-width: 0;
}
.comment-composer-heading,
.comment-composer-footer {
  flex: none;
  min-height: 80rpx;
}
.comment-composer-footer {
  padding-top: 16rpx;
}

/* 微信端 hidden 属性会被容器的 flex 覆盖，收起时同时显式隐藏。 */
.comment-composer-panel-hidden {
  display: none;
}
.comment-composer-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-bottom: 0;
}
.comment-composer-title {
  min-width: 0;
  color: var(--theme-ink);
  font-size: 32rpx;
  font-weight: 650;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.comment-composer-close {
  flex: 0 0 56rpx;
  width: 56rpx;
  min-height: 56rpx;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 38rpx;
  line-height: 56rpx;
}
.comment-composer-input {
  box-sizing: border-box;
  width: 100%;
  height: 172rpx;
  min-height: 156rpx;
  margin: 0;
  padding: 20rpx;
  border: 2rpx solid transparent;
  border-radius: 26rpx;
  background: var(--theme-comment-soft, #f4f6f8);
  color: var(--theme-ink);
  font-size: 30rpx;
  line-height: 1.65;
}
.comment-composer-context,
.comment-composer-feedback {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  min-width: 0;
}
.comment-composer-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.comment-composer-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12rpx;
  min-width: 0;
  font-size: 22rpx;
  color: var(--theme-muted);
}
.comment-composer-identity {
  max-width: 100%;
  padding: 4rpx 12rpx;
  border-radius: 10rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
  overflow-wrap: anywhere;
}
.comment-composer-count {
  white-space: nowrap;
}
.comment-composer-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
  max-width: 100%;
  gap: 12rpx;
  margin-left: auto;
}
.comment-composer-submit,
.comment-composer-cancel {
  width: auto;
  min-height: 84rpx;
  margin: 0;
  padding: 12rpx 28rpx;
  border: 0;
  border-radius: 16rpx;
  font-size: 26rpx;
  line-height: 1.7;
}
.comment-composer-submit {
  min-width: 148rpx;
  border-radius: 50rpx;
  background: var(--theme-brand);
  color: var(--theme-on-brand);
  font-size: 28rpx;
  font-weight: 620;
}
.comment-composer-cancel {
  background: transparent;
  padding: 12rpx 6rpx;
  color: var(--theme-muted);
}
.comment-composer-close::after,
.comment-composer-submit::after,
.comment-composer-cancel::after {
  border: 0;
}
.comment-composer-input:focus {
  border-color: var(--theme-teal);
}
.comment-composer-submit[disabled] {
  opacity: 0.62;
  background: var(--theme-brand);
  color: var(--theme-on-brand);
}
.comment-composer-heading {
  min-height: 68rpx;
}
.comment-composer-title,
.comment-composer-count,
.comment-composer-submit text {
  line-height: 1.35;
  height: auto;
  min-height: 0;
  margin: 0;
  padding: 0;
}
.comment-composer-body {
  padding: 0;
  gap: 16rpx;
}
.comment-composer-submit {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10rpx;
  white-space: nowrap;
  line-height: 1.35;
  padding: 12rpx 28rpx;
}
.send-icon {
  width: 32rpx;
  height: 32rpx;
  filter: brightness(0) invert(1);
  flex: none;
}
.comment-composer-panel text {
  margin: 0;
}
.comment-composer-panel .comment-composer-meta,
.comment-composer-panel .comment-composer-actions {
  align-items: center;
}
</style>

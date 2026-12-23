<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { computed, ref, watch } from 'vue'
import type { ContentSort } from '@/types/content'

const props = defineProps<{
  plaza?: boolean
  keyword: string
  sort: ContentSort
  disabled?: boolean
  supportSort?: boolean
  hideSort?: boolean
  placeholder?: string
}>()
const emit = defineEmits<{ search: [keyword: string, sort: ContentSort] }>()
const draft = ref(props.keyword)
const options = computed<{ value: ContentSort; label: string }[]>(() => [
  { value: 'time', label: '最新' },
  { value: 'hot', label: '最热' },
  ...(props.supportSort ? [{ value: 'support' as const, label: '按支持数' }] : []),
])
const selected = computed(() =>
  Math.max(
    0,
    options.value.findIndex((item) => item.value === props.sort),
  ),
)
watch(
  () => props.keyword,
  (keyword) => {
    draft.value = keyword
  },
)

function submit() {
  if (!props.disabled) emit('search', draft.value.trim(), props.sort)
}
function reset() {
  if (props.disabled) return
  draft.value = ''
  emit('search', '', props.sort)
}
function changeSort(event: { detail: { value: string | number } }) {
  const option = options.value[Number(event.detail.value)]
  if (!props.disabled && option) emit('search', props.keyword, option.value)
}
</script>

<template>
  <view v-if="plaza" class="search">
    <view class="input"
      ><AppIcon name="search" :size="26" /><input
        v-model="draft"
        class="query-box"
        type="text"
        placeholder="搜索标题或正文"
        placeholder-style="color:#b8c0c7"
        :maxlength="80"
        confirm-type="search"
        :disabled="disabled"
        @confirm="runPageAction(submit)"
      />
      <button
        v-if="draft || keyword"
        class="clear-button"
        :disabled="disabled"
        :loading="isPageActionPending('plaza-search-reset')"
        @click="runPageAction(reset, 'plaza-search-reset')"
      >
        清空
      </button>
    </view>
    <button
      class="chip"
      :disabled="disabled"
      :loading="isPageActionPending('plaza-search-submit')"
      @click="runPageAction(submit, 'plaza-search-submit')"
    >
      搜索
    </button>
    <button
      class="chip sort"
      :disabled="disabled"
      @click="emit('search', keyword, sort === 'time' ? 'hot' : 'time')"
    >
      {{ sort === 'time' ? '最新' : '最热' }}<view class="triangle" />
    </button>
  </view>
  <view v-else class="search-bar">
    <view class="search-field">
      <input
        v-model="draft"
        class="search-input"
        :aria-label="placeholder ?? '搜索标题或正文'"
        :placeholder="placeholder ?? '搜索标题或正文'"
        confirm-type="search"
        :maxlength="80"
        :disabled="disabled"
        @confirm="runPageAction(submit)"
      />
      <button
        v-if="draft || keyword"
        class="clear-button"
        :disabled="disabled"
        :loading="isPageActionPending('content-search-clear')"
        @click="runPageAction(reset, 'content-search-clear')"
      >
        清空
      </button>
      <button
        class="search-button"
        :disabled="disabled"
        :loading="isPageActionPending('content-search-submit')"
        @click="runPageAction(submit, 'content-search-submit')"
      >
        搜索
      </button>
    </view>
    <picker
      v-if="!hideSort"
      class="sort-picker"
      :range="options"
      range-key="label"
      :value="selected"
      :disabled="disabled"
      @change="runPageAction(() => changeSort($event))"
    >
      <view>{{ options[selected]?.label }} ▾</view>
    </picker>
  </view>
</template>

<style scoped lang="scss">
@use './task-box-paper' as p;
.chip {
  @include p.action;
}
.search,
.input {
  display: flex;
  align-items: center;
}
.search {
  gap: 16rpx;
}
.input,
.chip {
  height: 72rpx;
  border: 2rpx solid #ece2d6;
  background: #fff;
  border-radius: 20rpx;
  font-size: 24rpx;
  padding: 0 23rpx;
  gap: 13rpx;
  color: #606e78;
}
.input {
  flex: 1;
  min-width: 0;
}

.input .query-box {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  min-height: 0;
  flex: 1;
  min-width: 0;
  font: inherit;
  height: 60rpx;
  color: #344454;
}
.sort {
  padding: 0 19rpx;
}
.triangle {
  border-top: 8rpx solid;
  border-left: 5rpx solid transparent;
  border-right: 5rpx solid transparent;
}

.search-bar {
  display: flex;
  gap: 16rpx;
  align-items: center;
  margin: 0 0 24rpx;
}
.search-field {
  display: flex;
  flex: 1;
  min-width: 0;
  gap: 10rpx;
  align-items: center;
}
.search-field .search-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 16rpx;
  font-size: 26rpx;
  height: 88rpx;
  border-radius: 16rpx;
}
.search-field button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: auto;
  min-height: 32px;
  margin: 0;
  padding: 0 12rpx;
  font-size: 24rpx;
  line-height: 1.4;
  white-space: nowrap;
}
.search-field .clear-button {
  color: var(--theme-teal);
  background: transparent;
}
.sort-picker {
  flex: 0 0 auto;
  color: var(--theme-teal);
  font-size: 26rpx;
  white-space: nowrap;
  margin: 0;
  min-height: 88rpx;
  display: flex;
  align-items: center;
  padding: 12rpx 20rpx;
  border-radius: 16rpx;
}
</style>

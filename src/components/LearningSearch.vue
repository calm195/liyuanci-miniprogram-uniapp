<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
import { computed } from 'vue'
const props = defineProps<{ modelValue: string; label: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string]; search: [] }>()
const value = computed({
  get: () => props.modelValue,
  set: (v: string) => emit('update:modelValue', v),
})
</script>
<template>
  <view class="learning-search"
    ><input
      v-model="value"
      class="ui-input"
      :placeholder="label"
      :aria-label="label"
      confirm-type="search"
      :maxlength="100"
      @confirm="runPageAction(() => emit('search'))"
    /><button
      class="ui-button"
      :loading="isPageActionPending('learning-search')"
      @click="runPageAction(() => emit('search'), 'learning-search')"
    >
      搜索
    </button></view
  >
</template>

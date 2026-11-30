<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
import { computed } from 'vue'
const props = defineProps<{
  label: string
  value: string
  options: { value: string; name: string }[]
}>()
const emit = defineEmits<{ change: [value: string] }>()
const selected = computed(() =>
  Math.max(
    0,
    props.options.findIndex((o) => o.value === props.value),
  ),
)
function select(index: string | number) {
  const item = props.options[Number(index)]
  if (item) emit('change', item.value)
}
</script>
<template>
  <picker
    :range="options"
    range-key="name"
    :value="selected"
    @change="runPageAction(() => select($event.detail.value))"
    ><view class="learning-picker"
      ><text>{{ label }}</text
      ><text>{{ options[selected]?.name }} ▾</text></view
    ></picker
  >
</template>

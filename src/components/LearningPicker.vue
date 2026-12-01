<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
import { computed } from 'vue'
const props = defineProps<{
  primary?: string
  secondary?: string
  label: string
  hideLabel?: boolean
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
    :aria-label="hideLabel ? label : undefined"
    @change="runPageAction(() => select($event.detail.value))"
    ><view class="learning-picker" :class="{ 'learning-target-picker': !!primary }"
      ><template v-if="primary"
        ><view class="learning-target"
          ><text class="learning-row-title">{{ primary }}</text
          ><text v-if="secondary" class="learning-meta">{{ secondary }}</text></view
        ><text class="learning-arrow" aria-hidden="true">›</text></template
      ><template v-else
        ><text v-if="!hideLabel">{{ label }}</text
        ><text class="learning-picker-value">{{ options[selected]?.name }} ▾</text></template
      ></view
    ></picker
  >
</template>

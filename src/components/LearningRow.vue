<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
defineProps<{
  url: string
  title: string
  subtitle?: string
  tag?: string
  badge?: string
  valid?: number
}>()
</script>
<template>
  <navigator class="learning-row" :url="url"
    ><view class="learning-row-main"
      ><text class="learning-row-title">{{ title }}</text
      ><text v-if="tag" class="learning-tag">{{ tag }}</text
      ><text v-if="subtitle" class="learning-meta">{{ subtitle }}</text
      ><text v-if="valid !== undefined" class="learning-valid"
        >{{ valid }}人认为本资料有效</text
      ></view
    ><text v-if="badge" class="learning-tag learning-credit">{{ badge }}</text
    ><text class="learning-arrow" aria-hidden="true">›</text></navigator
  >
</template>

<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
defineProps<{ title: string; description: string }>()
</script>
<template>
  <view class="learning-hero">
    <view class="learning-hero-copy"
      ><text class="learning-hero-title">{{ title }}</text
      ><text class="learning-hero-description">{{ description }}</text></view
    >
    <image
      class="learning-hero-art"
      src="/static/illustrations/pavilion.png"
      mode="aspectFit"
      aria-hidden="true"
    />
  </view>
</template>

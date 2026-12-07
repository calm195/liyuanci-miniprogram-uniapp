<script setup lang="ts">
defineProps<{ value: string }>()
</script>
<template>
  <view class="identity-display-preview">
    <text class="identity-preview-label">公开预览</text>
    <text class="identity-preview-value">{{ value }}</text>
  </view>
</template>
<style scoped>
.identity-display-preview {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  min-width: 0;
  padding: 22rpx;
  border-radius: 20rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
}
.identity-preview-label,
.identity-preview-value {
  margin: 0;
  font-size: 25rpx;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.identity-preview-label {
  font-weight: 700;
}
</style>

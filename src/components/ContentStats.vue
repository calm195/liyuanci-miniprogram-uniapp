<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue'
defineProps<{
  spread?: boolean
  views?: number
  comments?: number
  applications?: number
  detail?: boolean
}>()
function count(value: number) {
  return value >= 10000 ? `${(value / 10000).toFixed(1)}万` : String(value)
}
</script>
<template>
  <view
    v-if="detail || applications !== undefined || comments !== undefined || views !== undefined"
    class="content-stats"
    :class="{ detail, spread }"
  >
    <slot />
    <view v-if="applications !== undefined" class="stat-item" :aria-label="`应愿 ${applications}`">
      <AppIcon v-if="detail" name="heart" :size="28" /><text>应愿 {{ count(applications) }}</text>
    </view>
    <view v-if="comments !== undefined" class="stat-item" :aria-label="`评论 ${comments}`">
      <AppIcon v-if="detail" name="chat" :size="28" /><text>评论 {{ count(comments) }}</text>
    </view>
    <view v-if="views !== undefined" class="stat-item" :aria-label="`浏览 ${views} 次`">
      <AppIcon name="eye" :size="28" /><text>{{ detail ? '浏览 ' : '' }}{{ count(views) }}</text>
    </view>
  </view>
</template>
<style scoped>
.content-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 24rpx;
  color: var(--theme-muted);
  font-size: 24rpx;
  min-height: 72rpx;
  line-height: 1.5;
}
.content-stats text {
  margin: 0;
}
.stat-item {
  display: flex;
  align-items: center;
  gap: 6rpx;
  align-items: center;
  white-space: nowrap;
}
.content-stats.detail {
  gap: 4rpx 20rpx;
  font-variant-numeric: tabular-nums;
  min-height: 0;
}
.content-stats.spread {
  justify-content: space-between;
}
</style>

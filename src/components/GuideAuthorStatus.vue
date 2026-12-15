<script setup lang="ts">
import { myGuideStatus, type MyGuide } from '@/api/guides'

defineProps<{ status: MyGuide['status']; visible?: boolean }>()
</script>

<template>
  <text class="author-status" :class="'is-' + status">{{
    status === 'published' && visible !== true
      ? visible === false
        ? '暂不可见'
        : '状态待确认'
      : myGuideStatus[status]
  }}</text>
</template>

<style scoped>
.author-status {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  min-height: 40rpx;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
  color: var(--theme-muted);
  background: var(--theme-canvas);
  font-size: 22rpx;
  line-height: 1.3;
  white-space: nowrap;
}
.author-status.is-pending {
  color: var(--theme-warning-ink);
  background: var(--theme-warning);
}
.author-status.is-published {
  color: var(--theme-success-ink);
  background: var(--theme-success);
}
.author-status.is-rejected {
  color: var(--theme-danger);
  background: var(--theme-peach);
}
</style>

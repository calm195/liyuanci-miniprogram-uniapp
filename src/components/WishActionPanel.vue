<script setup lang="ts">
import AppSheet from './AppSheet.vue'
import { displayTime } from '@/utils/time'
import type { WishPublicContent } from '@/types/wish'
defineProps<{ sheet: boolean; sharing?: WishPublicContent; busy: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>
<template>
  <AppSheet
    v-if="sheet"
    :title="sharing ? '分享心愿' : '更多操作'"
    :busy="busy"
    @close="emit('close')"
  >
    <view v-if="sharing" class="invite">
      <view class="label">{{ sharing.title }}</view>
      <view class="copy"
        >{{ sharing.task_box_event_name || '任务盒' }} ·
        {{ displayTime(sharing.task_box_opens_at) }} 开启</view
      >
    </view>
    <slot />
  </AppSheet>
  <slot v-else />
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.invite {
  @include p.cream;
  border-radius: 30rpx;
  padding: 32rpx;
  margin: 24rpx 0;
}
.label {
  font-weight: 700;
  font-size: 30rpx;
  overflow-wrap: anywhere;
}
.copy {
  font-size: 26rpx;
  color: #655649;
  margin: 23rpx 0;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>

<script setup lang="ts">
import TaskBoxProgress from '@/components/TaskBoxProgress.vue'
import { revealed } from '@/utils/task-box'
import type { BoxHistory } from '@/types/task-box'
import { submissionLabel, phaseLabel } from '@/utils/task-box'
import { displayTime } from '@/utils/time'
import { wishStateLabels, reviewLabel } from '@/utils/wish'
import type { WishState } from '@/types/wish'
const props = defineProps<{ item: BoxHistory; role: 'owner' | 'sender' }>()
const emit = defineEmits<{ filter: [item: BoxHistory] }>()
function status(item: BoxHistory) {
  if (props.role === 'sender') return item.task ? '已公开' : submissionLabel(item.status)
  return Object.hasOwnProperty.call(wishStateLabels, item.status)
    ? reviewLabel(item.status as WishState, item.review_stage, item.phase)
    : '查看心愿'
}
function link(item: BoxHistory) {
  return (
    '/pages/wish-detail/index?id=' +
    encodeURIComponent(item.wish_id) +
    (props.role === 'owner'
      ? '&manage=1'
      : item.task
        ? '&task=' + encodeURIComponent(item.task.id)
        : '&submission=' + encodeURIComponent(item.id))
  )
}
</script>
<template>
  <view class="ui-section ui-stack">
    <button class="ui-link" @click="emit('filter', item)">
      {{ item.event_name }} · {{ phaseLabel(item.phase) }} ›
    </button>
    <navigator :url="link(item)" class="box-row">
      <text class="ui-section-title">{{ item.title || '心愿暂不可查看' }}</text>
      <text class="ui-meta">{{ displayTime(item.opens_at) }} 开盒</text>
      <text v-if="role === 'sender' && !item.task" class="ui-copy"
        >{{ item.ordinal ? '第 ' + item.ordinal + ' 次投递' : '投递记录' }} ·
        {{ status(item) }}</text
      >
      <text v-else class="ui-copy"
        >{{ status(item)
        }}{{ item.task?.feedback?.status === 'approved' ? ' · 已完成' : '' }} ›</text
      >
      <TaskBoxProgress
        v-if="role === 'owner' && item.status === 'published'"
        :data="item"
        :opened="revealed(item.phase)"
        compact
      />
      <text v-if="item.task" class="ui-copy">{{ item.task.kind }} · {{ item.task.body }}</text>
    </navigator>
  </view>
</template>
<style scoped>
.box-row {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  overflow-wrap: anywhere;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { cardColor } from '@/utils/task-box'
import { boxDate, useBoxProgress } from '@/utils/box-presentation'
import type { BoxProgress } from '@/types/task-box'
import TaskBoxStrip from './TaskBoxStrip.vue'
const props = defineProps<{
  data: BoxProgress
  opened: boolean
  compact?: boolean
  name?: string
  opensAt?: string
  canShare?: boolean
}>()
const emit = defineEmits<{ share: [] }>()
const time = computed(() => boxDate(props.opensAt))
const { count, kinds, progress } = useBoxProgress(props)
const colors = computed(() => kinds.value.map(cardColor))
</script>
<template>
  <view class="summary" :class="{ compact }">
    <view class="head">
      <view class="name"
        ><view class="lock" :class="{ unlocked: opened }" />{{ name || '任务盒' }}</view
      >
      <view class="count"
        >{{ progress
        }}{{ compact && !opened && opensAt ? ' · 内容封存至 ' + time.short : '' }}</view
      >
    </view>
    <TaskBoxStrip :empty="count === 0" :colors="colors" :extra="(count ?? 0) - colors.length" />
    <view v-if="!compact" class="foot">
      <view>{{ opened ? '已通过审核的任务卡已公开' : '内容暂不公开 · 每人最多 2 张' }}</view>
      <view class="date">{{
        opened ? '已开启' : opensAt ? time.at + ' 开启' : '开启时间待核实'
      }}</view>
    </view>
    <view
      v-if="canShare && !compact && count === 0 && !opened"
      role="button"
      class="guide"
      @click="emit('share')"
      >盒子还是空的。先 <view class="date">分享</view> 出去，再等第一个路过的人给你出题。</view
    >
  </view>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.summary {
  @include p.cream;
  border-radius: 30rpx;
  padding: 24rpx 26rpx;
  display: flex;
  flex-direction: column;
  gap: 17rpx;
  font-size: 21rpx;
  line-height: 32rpx;
  color: #af9176;
}
.head,
.foot,
.compact {
  @include p.row;
}
.name,
.date {
  color: #9d5233;
  font-weight: 700;
}
.name {
  display: flex;
  align-items: center;
  gap: 12rpx;
  font-size: 26rpx;
  line-height: 40rpx;
}
.lock {
  color: #ab4c2e;
  width: 18rpx;
  height: 14rpx;
  border: 2rpx solid;
  border-radius: 4rpx;
  position: relative;
  margin: 6rpx 0 0 5rpx;
}
.lock::before {
  content: '';
  position: absolute;
  width: 8rpx;
  height: 7rpx;
  top: -10rpx;
  left: 1rpx;
  border: 2rpx solid;
  border-bottom: none;
  border-radius: 7rpx 7rpx 0 0;
}
.unlocked::before {
  left: 9rpx;
}
.date {
  font-size: 22rpx;
}
.guide .date {
  display: inline;
}
.summary .guide {
  margin: 0;
  color: inherit;
  background: #ffffffa6;
  border-radius: 18rpx;
  line-height: 36rpx;
  font-size: 22rpx;
  padding: 16rpx 20rpx;
}
.compact {
  flex-direction: row;
  gap: 6rpx;
  padding: 17rpx 22rpx;
  border-radius: 24rpx;
}
.compact .head {
  display: block;
}
.compact .name {
  font-size: 22rpx;
  line-height: 34rpx;
}
.compact .count {
  font-size: 20rpx;
  line-height: 30rpx;
}
.foot,
.head,
.compact {
  flex-wrap: wrap;
}
.lock {
  flex: none;
}
.head,
.name {
  max-width: 100%;
  overflow-wrap: anywhere;
}
.compact .head {
  flex: 1;
  min-width: 210rpx;
}
</style>

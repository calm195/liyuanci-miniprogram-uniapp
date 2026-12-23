<script setup lang="ts">
import { computed } from 'vue'
import { cardColor } from '@/utils/task-box'
import type { BoxProgress } from '@/types/task-box'
const props = defineProps<{ data: BoxProgress; opened: boolean; compact?: boolean }>()
const count = computed(() =>
  Number.isSafeInteger(props.data.task_count) && props.data.task_count! >= 0
    ? props.data.task_count
    : undefined,
)
const kinds = computed(() =>
  Array.isArray(props.data.card_kinds)
    ? props.data.card_kinds.slice(0, Math.min(props.compact ? 4 : 5, count.value ?? 0))
    : [],
)
const hasCards = computed(() => Array.isArray(props.data.card_kinds))
const progress = computed(() => {
  const n = count.value
  if (n === undefined) return '任务进度待核实'
  if (!props.opened) return '已挂 ' + n + ' 张卡'
  if (!n) return '已开盒 · 暂无任务卡'
  const done = props.data.completed_count
  return Number.isSafeInteger(done) && done! >= 0 && done! <= n
    ? '已完成 ' + done + ' / ' + n
    : '完成进度待核实'
})
</script>
<template>
  <view class="progress" :class="{ compact }">
    <view v-if="count === 0" class="cards" aria-label="空盒"
      ><view v-for="i in 3" :key="i" class="slot"
    /></view>
    <view v-else-if="count && hasCards" class="cards">
      <view
        v-for="(kind, i) in kinds"
        :key="i"
        class="card"
        :style="{ backgroundColor: cardColor(kind) }"
        :aria-label="kind"
        ><view class="stroke"
      /></view>
      <text v-if="count > kinds.length" class="extra">+{{ count - kinds.length }}</text>
    </view>
    <text class="label">{{ progress }}</text>
  </view>
</template>
<style scoped>
.progress,
.cards {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.progress {
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 18rpx 22rpx;
  border-radius: 24rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
}
.cards {
  gap: 8rpx;
}
.card,
.slot {
  width: 34rpx;
  height: 44rpx;
  border-radius: 8rpx;
  box-sizing: border-box;
}
.slot {
  border: 2rpx dashed var(--theme-teal);
  opacity: 0.4;
}
.stroke {
  height: 4rpx;
  border-radius: 5rpx;
  background: rgba(255, 255, 255, 0.8);
  margin: 10rpx 7rpx 0;
  box-shadow: 0 8rpx rgba(255, 255, 255, 0.42);
}
.label,
.extra {
  font-size: 26rpx;
  font-weight: 600;
}
.compact {
  padding: 12rpx 18rpx;
}
</style>

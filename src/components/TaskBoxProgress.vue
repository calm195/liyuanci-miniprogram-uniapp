<script setup lang="ts">
import { useBoxProgress } from '@/utils/box-presentation'
import { cardColor } from '@/utils/task-box'
import type { BoxProgress } from '@/types/task-box'
const props = defineProps<{ data: BoxProgress; opened: boolean; compact?: boolean }>()
const { count, kinds, progress, hasCards } = useBoxProgress(props)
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

<script setup lang="ts">
import { computed } from 'vue'
import { kinds, type Card } from './samples'
const props = defineProps<{ cards: Card[]; compact?: boolean }>()
const cover = computed(() => props.cards.slice(0, props.compact ? 4 : 5).map((c) => kinds[c.kind]))
</script>
<template>
  <view class="strip">
    <template v-if="cards.length">
      <view
        v-for="(c, i) in cover"
        :key="i"
        class="ticket"
        :style="{ backgroundColor: c.color }"
        :aria-label="c.name"
        ><view class="tear"
      /></view>
      <text v-if="cards.length > cover.length" class="stub"
        >+{{ cards.length - cover.length }}</text
      >
    </template>
    <template v-else><view v-for="n in 3" :key="n" class="ticket blank" /></template>
  </view>
</template>
<style scoped lang="scss">
.strip {
  display: flex;
  align-items: center;
  gap: 10rpx;
  min-height: 68rpx;
}
.ticket,
.stub {
  width: 46rpx;
  height: 66rpx;
  box-sizing: border-box;
  border-radius: 10rpx;
  background: white;
}
.ticket {
  transform: rotate(-5deg);
  box-shadow: 0 4rpx 9rpx #86572a32;
}
.ticket:nth-child(even) {
  transform: rotate(5deg);
}
.tear {
  margin: 22rpx 8rpx 0;
  border-top: 2rpx dashed #ffffffbd;
}
.blank,
.stub {
  border: 2rpx dashed #e6cbb0;
  box-shadow: none;
}
.ticket.blank {
  transform: rotate(-5deg);
}
.stub {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20rpx;
  font-style: italic;
  color: #b58965;
  width: 49rpx;
}
</style>

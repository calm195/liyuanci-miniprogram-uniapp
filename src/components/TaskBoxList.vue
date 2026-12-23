<script setup lang="ts">
import { computed } from 'vue'
import { boxDate } from '@/utils/box-presentation'
import type { BoxEvent, BoxDetail } from '@/types/task-box'
const props = defineProps<{
  event: BoxEvent
  remaining: number
  opened: boolean
  cards?: BoxDetail['sealed_cards']
  count?: number
}>()
const time = computed(() => boxDate(props.event.opens_at))
const clock = computed(() =>
  [86400, 3600, 60, 1].map((unit, i) => {
    const n = Math.floor(props.remaining / unit)
    return {
      label: ['天', '时', '分', '秒'][i],
      value: String(i === 0 ? n : n % (i === 1 ? 24 : 60)).padStart(2, '0'),
    }
  }),
)
</script>
<template>
  <view class="caption"
    ><view class="name"
      >任务卡 <view class="count">{{ count ?? '—' }}</view></view
    ><view>{{ opened ? '已开启' : time.short + ' 统一开启' }}</view></view
  >
  <template v-if="!opened">
    <view class="clock">
      <view
        ><view class="label">{{ remaining ? '距统一开启' : '正在核实开盒状态…' }}</view
        ><view>{{ time.at }} · 全部任务卡公开</view></view
      >
      <view v-if="remaining" class="timer"
        ><view v-for="piece in clock" :key="piece.label" class="tile"
          ><view class="digits">{{ piece.value }}</view
          >{{ piece.label }}</view
        ></view
      >
    </view>
    <view v-if="cards?.length" class="rows">
      <view v-for="(card, i) in cards" :key="i" class="task"
        ><view class="row">
          <view class="icon" style="color: #c38c5f"><view class="lock" /></view>
          <view class="lines"
            ><view class="kind">一张「{{ card.kind }}」任务卡</view
            ><view class="note"
              >{{ card.label }} · {{ time.dotted }} 开启 · 内容暂不公开</view
            ></view
          >
          <view class="num">#{{ i + 1 }}</view></view
        ></view
      >
    </view>
  </template>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.caption,
.clock {
  @include p.row;
  color: #b09277;
  font-size: 21rpx;
}
.caption {
  padding: 0 4rpx;
  height: 44rpx;
  margin-bottom: 13rpx;
}
.name {
  font-size: 30rpx;
  line-height: 44rpx;
  color: #222a32;
  font-weight: 700;
}
.count {
  display: inline;
  font-size: 24rpx;
  font-weight: 500;
  color: #a9b1b8;
  vertical-align: 2rpx;
  margin-left: 8rpx;
}
.clock {
  @include p.cream;
  position: sticky;
  top: 0;
  z-index: 2;
  min-height: 125rpx;
  padding: 16rpx 24rpx;
  border-radius: 26rpx;
  font-size: 20rpx;
  line-height: 32rpx;
  color: #af9176;
  gap: 5rpx;
  flex-wrap: wrap;
}
.label {
  font-size: 24rpx;
  font-weight: 700;
  line-height: 32rpx;
  color: #9d5233;
  margin-bottom: 12rpx;
}
.timer {
  display: flex;
  gap: 8rpx;
}
.tile {
  min-width: 60rpx;
  height: 73rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: white;
  border: 2rpx solid #f1e2d2;
  border-radius: 14rpx;
  line-height: 22rpx;
  font-size: 16rpx;
}
.digits {
  font-size: 32rpx;
  font-weight: 700;
  line-height: 42rpx;
  font-variant-numeric: tabular-nums;
  color: #985537;
}
.rows {
  padding-top: 20rpx;
}
.task {
  border-bottom: 2rpx dashed #eee6db;
  padding: 0 4rpx;
}
.row {
  display: flex;
  gap: 20rpx;
  align-items: center;
  min-height: 123rpx;
}
.icon {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fbf2e9;
  width: 64rpx;
  height: 64rpx;
  border-radius: 18rpx;
}
.lock {
  border: 2rpx solid;
  width: 20rpx;
  height: 15rpx;
  position: relative;
  border-radius: 4rpx;
  margin-top: 8rpx;
}
.lock::before {
  content: '';
  position: absolute;
  left: 2rpx;
  top: -10rpx;
  width: 8rpx;
  height: 7rpx;
  border-radius: 8rpx 8rpx 0 0;
  border: 2rpx solid;
  border-bottom: none;
}
.lines {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  padding: 12rpx 0;
}
.kind {
  color: #505b64;
  font-size: 26rpx;
  font-weight: 700;
  line-height: 38rpx;
}
.note {
  color: #ad9b87;
  font-size: 21rpx;
  line-height: 31rpx;
  margin-top: 7rpx;
}
.num {
  font-size: 22rpx;
  color: #c0a589;
}
</style>

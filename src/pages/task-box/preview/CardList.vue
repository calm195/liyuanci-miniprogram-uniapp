<script setup lang="ts">
import { computed } from 'vue'
import { kinds, type Campaign, type Card } from './samples'
const props = defineProps<{ campaign: Campaign; cards: Card[]; remaining: number }>()
const clock = computed(() =>
  [86400, 3600, 60, 1].map((unit, i) => ({
    label: ['天', '时', '分', '秒'][i],
    value: String(Math.floor(props.remaining / unit) % [100, 24, 60, 60][i]).padStart(2, '0'),
  })),
)
</script>
<template>
  <view class="caption"
    ><view class="name"
      >任务卡 <text class="count">{{ cards.length }}</text></view
    ><text>{{
      remaining
        ? (campaign.occasion || campaign.shortDate + ' ') + '统一开启'
        : (campaign.occasion || '') + '已开启'
    }}</text></view
  >
  <view v-if="remaining" class="clock">
    <view
      ><view class="label">距统一开启</view><view>{{ campaign.at }} · 全部任务卡公开</view></view
    >
    <view class="timer"
      ><view v-for="piece in clock" :key="piece.label" class="tile"
        ><text class="digits">{{ piece.value }}</text
        >{{ piece.label }}</view
      ></view
    >
  </view>
  <view v-if="cards.length" class="rows">
    <view v-for="(c, i) in cards" :key="i" class="task">
      <view class="row">
        <view class="icon" :style="{ color: remaining ? '#c38c5f' : kinds[c.kind].color }"
          ><view v-if="remaining" class="lock" /><text v-else>{{ c.done ? '✓' : '✦' }}</text></view
        >
        <view class="lines"
          ><view class="kind">一张「{{ kinds[c.kind].name }}」任务卡</view>
          <view class="note"
            >{{ c.name
            }}{{
              remaining
                ? ' · ' + campaign.dotted + ' 开启 · 内容暂不公开'
                : c.done
                  ? ' · 已完成'
                  : ' · 已开启'
            }}</view
          >
        </view>
        <text class="num">#{{ i + 1 }}</text>
      </view>
      <view v-if="!remaining" class="body">{{ c.text }}</view>
    </view>
  </view>
  <view v-else class="zero">{{
    remaining ? '还没有挂上的任务卡。' : '这个盒子里没有任务卡。'
  }}</view>
</template>
<style scoped lang="scss">
@use './paper' as p;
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
  font-size: 24rpx;
  font-weight: 500;
  color: #a9b1b8;
  vertical-align: 2rpx;
  margin-left: 8rpx;
}
.clock {
  @include p.cream;
  position: sticky;
  top: calc(var(--status-bar-height) + var(--navigation-height));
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
  width: 60rpx;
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
.body {
  font-size: 26rpx;
  line-height: 1.65;
  padding: 0 12rpx 24rpx 84rpx;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.zero {
  padding: 52rpx 0;
  text-align: center;
  font-size: 24rpx;
  color: #9c8d7f;
}
</style>

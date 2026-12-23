<script setup lang="ts">
defineProps<{ colors: string[]; extra: number; empty: boolean }>()
</script>
<template>
  <view class="strip" aria-hidden="true">
    <template v-if="empty"><view v-for="n in 3" :key="n" class="ticket blank" /></template>
    <template v-else>
      <view v-for="(color, i) in colors" :key="i" class="ticket" :style="{ backgroundColor: color }"
        ><view class="tear"
      /></view>
      <view v-if="extra > 0" class="stub">+{{ extra }}</view>
    </template>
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
.stub {
  min-width: 49rpx;
  width: auto;
  padding: 0 4rpx;
}
</style>

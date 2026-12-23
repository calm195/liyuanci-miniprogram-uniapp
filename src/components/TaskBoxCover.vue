<script setup lang="ts">
import TaskBoxStrip from './TaskBoxStrip.vue'
defineProps<{
  cover: {
    event: { category: string }
    sealed: boolean
    badge: string
    title: string
    copy: string
    slots: boolean
    colors: string[]
    extra: number
    action: string
    footer: string
  }
  disabled?: boolean
}>()
const emit = defineEmits<{ enter: [] }>()
</script>
<template>
  <button class="cover" :disabled="disabled" @click="emit('enter')">
    <view class="line">
      <view class="badge">✦ {{ cover.event.category.trim() }}</view>
      <view class="phase"><view v-if="cover.sealed" class="lock" />{{ cover.badge }}</view>
    </view>
    <view class="headline">{{ cover.title }}</view>
    <view class="desc">{{ cover.copy }}</view>
    <view class="line ribbon"
      ><TaskBoxStrip :empty="cover.slots" :colors="cover.colors" :extra="cover.extra" /><view
        class="go"
        >{{ cover.action }}<view v-if="!disabled" class="arrow" /></view
    ></view>
    <view v-if="cover.footer" class="tail">{{ cover.footer }}</view>
  </button>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.cover {
  @include p.action;
  display: block;
  text-align: left;
  width: 100%;
  padding: 30rpx 30rpx 26rpx;
  border: 2rpx solid #edd8c0;
  border-radius: 36rpx;
  box-shadow: 0 12rpx 42rpx #85553310;
  background:
    radial-gradient(ellipse 216rpx 149rpx at 94% 6%, #f3e3d0, transparent 70%),
    linear-gradient(145deg, #fdfaf4, #fbefdf);
}
.line {
  @include p.row;
}
.badge,
.phase,
.go {
  display: flex;
  align-items: center;
  gap: 10rpx;
  color: #ad482e;
  background: white;
  border: 2rpx solid #edd8c0;
  padding: 0 16rpx;
  height: 44rpx;
  line-height: 1.3;
  font-size: 21rpx;
  font-weight: 700;
  border-radius: 50rpx;
}
.phase {
  background: #ffffffb8;
  font-weight: 400;
  color: #a57b54;
}
.lock {
  width: 18rpx;
  height: 14rpx;
  position: relative;
  border: 2rpx solid;
  border-radius: 4rpx;
  margin: 5rpx 0 0 4rpx;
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
.headline {
  margin: 20rpx 0 6rpx;
  font-size: 38rpx;
  line-height: 50rpx;
  color: #843524;
  font-weight: 750;
}
.desc {
  width: 496rpx;
  word-break: break-all;
  color: #97765d;
  font-size: 24rpx;
  line-height: 37rpx;
  min-height: 74rpx;
}
.ribbon {
  margin: 22rpx 0 24rpx;
}
.go {
  height: 54rpx;
  font-size: 23rpx;
  padding: 0 28rpx 0 20rpx;
  border: none;
  gap: 13rpx;
  box-shadow: 0 5rpx 18rpx #96572118;
}
.arrow {
  width: 12rpx;
  height: 12rpx;
  transform: rotate(45deg);
  border: solid currentColor;
  border-width: 2.5rpx 2.5rpx 0 0;
}
.tail {
  color: #ae6944;
  font-size: 23rpx;
  line-height: 34rpx;
}

.cover {
  overflow-wrap: anywhere;
  box-sizing: border-box;
}
.badge {
  height: auto;
  min-height: 44rpx;
  max-width: 65%;
}
.desc {
  max-width: 100%;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ribbon {
  flex-wrap: wrap;
  row-gap: 12rpx;
}
.go {
  margin-left: auto;
}
</style>

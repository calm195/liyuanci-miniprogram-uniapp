<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import CardStrip from './CardStrip.vue'
import { progress, type Campaign, type Card } from './samples'
defineProps<{
  campaign: Campaign
  cards: Card[]
  started: boolean
  opened: boolean
  days: number
  pending: boolean
  loading: boolean
  failed: boolean
}>()
const emit = defineEmits<{ enter: []; shortcut: [label: string]; retry: []; plaza: [] }>()
const quick = [
  ['wish', '许个心愿', '让善意发生'],
  ['whisper', '说说悄悄话', '有人在听'],
  ['buddy', '找个搭子', '遇见同路人'],
]
const second = ref(false)
</script>
<template>
  <view class="banner" role="button" aria-label="切换轮播" @click="second = !second">
    <image class="fish" mode="aspectFill" src="/static/illustrations/pond.jpg" />
    <view class="mist" />
    <view class="copy"
      ><view>鲤愿池 · 把善意交给彼此</view>
      <view class="slogan">{{
        second ? '你的善意，\n也是一份好运。' : '小心愿，\n也值得被看见。'
      }}</view>
      <view class="sub">{{
        second ? '去广场，遇见一份期待。' : '许愿有人应，悄悄话有人听。'
      }}</view>
    </view>
    <view class="dots"
      ><view class="dot" :class="{ lit: !second }" /><view class="dot" :class="{ lit: second }"
    /></view>
  </view>
  <view class="quick">
    <button v-for="item in quick" :key="item[0]" class="entry" @click="emit('shortcut', item[1])">
      <view class="circle"><AppIcon :name="'entry-' + item[0]" :size="108" /></view>
      <text>{{ item[1] }}</text
      ><text class="subline">{{ item[2] }}</text>
    </button>
  </view>
  <view v-if="loading" class="cover wait" role="status">正在读取任务盒进度…</view>
  <button v-else-if="failed" class="cover wait" @click="emit('retry')">
    暂时读不到任务盒进度，点此重试
  </button>
  <button v-else-if="pending && !opened" class="cover wait" @click="emit('enter')">
    你的任务盒正在审核，点此查看进度
  </button>
  <button v-else class="cover" @click="emit('enter')">
    <view class="line">
      <view class="badge">✦ {{ campaign.category }}</view>
      <view class="phase"
        ><view v-if="started && !opened" class="lock" />{{
          opened ? '已开盒' : started ? '封存中' : campaign.period
        }}</view
      >
    </view>
    <view class="headline">{{
      started ? campaign.name : opened ? '任务盒已开启' : '发起' + campaign.name
    }}</view>
    <view v-if="opened" class="desc">{{
      started
        ? progress(cards, opened) + '，快来看看大家写下的任务吧。'
        : '去广场看看大家收到了什么任务吧。'
    }}</view>
    <view v-else-if="started" class="desc">{{
      cards.length
        ? '已经挂上 ' + cards.length + ' 张卡，写了什么要等到 ' + campaign.dotted + ' 才能看到'
        : '还没有人来挂卡。分享给朋友，邀请他们给你出第一道题吧。'
    }}</view>
    <view v-else class="desc">{{ campaign.introduction }}{{ campaign.dayLabel }}才能拆开。</view>
    <view class="line ribbon"
      ><CardStrip :cards="started ? cards : []" /><view class="go"
        >{{
          opened ? (started ? '去拆盒' : '去广场') : started ? '距开启 ' + days + ' 天' : '去发起'
        }}<view class="arrow" /></view
    ></view>
    <view class="tail">{{
      opened
        ? campaign.greeting + '\u3000·\u3000愿每一份期待都有回应'
        : started
          ? '内容对你也是保密的\u3000·\u3000我发起的任务盒'
          : '发帖后别人才会来挂卡\u3000·\u3000' +
            (campaign.occasion ? '正文封存至' + campaign.occasion : '开盒前正文保密')
    }}</view>
  </button>
  <button class="more" @click="emit('plaza')">去心愿广场看看<view class="arrow" /></button>
</template>
<style scoped lang="scss">
@use './paper' as p;
.banner {
  position: relative;
  overflow: hidden;
  border-radius: 36rpx;
  height: 344rpx;
  background: #fdfbf6;
  border: 2rpx solid #f1e6d8;
}
.fish,
.mist {
  position: absolute;
}
.fish {
  width: 1152rpx;
  height: 540rpx;
  left: -385rpx;
  top: -174rpx;
  opacity: 0.73;
  filter: saturate(0.59);
}
.mist {
  inset: 0;
  background: linear-gradient(
    90deg,
    #fdfbf6 6%,
    #fbf7ef 37%,
    rgba(250, 246, 238, 0.18) 61%,
    #faf5ef11
  );
}
.copy {
  position: relative;
  padding: 32rpx;
  font-size: 20rpx;
  line-height: 32rpx;
  color: #8c7765;
}
.slogan {
  margin: 16rpx 0 18rpx;
  font-size: 49rpx;
  text-shadow: 0.6rpx 0 currentColor;
  font-weight: 800;
  line-height: 62rpx;
  color: #202a33;
  white-space: pre-line;
  letter-spacing: -1rpx;
}
.sub {
  font-size: 24rpx;
  color: #8b7f72;
}
.dots {
  position: absolute;
  left: 32rpx;
  bottom: 24rpx;
  display: flex;
  gap: 10rpx;
}
.dot {
  height: 10rpx;
  width: 10rpx;
  border-radius: 50%;
  background: #e3d5c5;
}
.lit {
  background: #d16249;
}
.quick {
  display: flex;
  margin: 26rpx 0 30rpx;
}
.entry {
  @include p.action;
  flex-direction: column;
  flex: 1;
  color: #101010;
  font-size: 27rpx;
  font-weight: 700;
  line-height: 37rpx;
}
.circle {
  border-radius: 50%;
  height: 108rpx;
  width: 108rpx;
  box-shadow: 0 10rpx 34rpx #7044251c;
  margin-bottom: 13rpx;
  line-height: 0;
}
.subline {
  color: #a3adb6;
  font-size: 21rpx;
  font-weight: 400;
  line-height: 35rpx;
}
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
.more {
  @include p.action;
  min-height: 88rpx;
  color: #ac5137;
  font-size: 24rpx;
  margin: 16rpx auto;
  gap: 12rpx;
}
.wait {
  color: #985537;
  font-size: 26rpx;
  padding: 65rpx 24rpx;
  text-align: center;
}
</style>

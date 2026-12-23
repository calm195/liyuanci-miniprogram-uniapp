<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue'
import BoxSummary from './BoxSummary.vue'
import { published, type Campaign, type Wish } from './samples'
defineProps<{ campaign: Campaign; wish: Wish; owner: boolean; opened: boolean; personal: number }>()
const emit = defineEmits<{ action: [name: string] }>()
</script>
<template>
  <view class="post">
    <view class="who"
      ><view class="avatar"
        ><image class="art" mode="aspectFill" src="/static/illustrations/pond.jpg"
      /></view>
      <view class="person"
        ><view class="author">{{ wish.author }}</view
        ><text class="id">ID LY6805210017</text></view
      >
      <button class="more" aria-label="更多" @click="emit('action', 'more')">
        <view v-for="i in 3" :key="i" class="point" />
      </button>
    </view>
    <view class="headline">{{ wish.title }}</view>
    <view class="body">{{ wish.text }}</view>
    <template v-if="!wish.ordinary">
      <view class="topic" role="button" @click="emit('action', 'plaza')">{{ campaign.topic }}</view>
      <BoxSummary
        :campaign="campaign"
        :cards="published(wish)"
        :opened="opened"
        @share="emit('action', 'share')"
      />
    </template>
    <view class="meta"
      ><view
        >{{ wish.ordinary ? '找搭子' : campaign.category }}&#x3000;{{ wish.campus }}&#x3000;{{
          wish.ordinary ? '长期有效' : '截止 ' + campaign.date
        }}</view
      >
      <view
        >发布 {{ campaign.published
        }}{{ wish.ordinary ? '' : '\u3000开启 ' + campaign.opens }}</view
      >
    </view>
    <view class="stats">
      <button class="counter" :class="{ hot: wish.liked }" @click="emit('action', 'like')">
        <AppIcon name="heart" :size="22" :active="wish.liked" />点赞 {{ wish.likes }}
      </button>
      <button v-if="!wish.ordinary" class="counter" @click="emit('action', 'cards')">
        <view class="doc" />任务卡 {{ published(wish).length }}
      </button>
      <view class="counter"><AppIcon name="eye" :size="24" />浏览 {{ wish.views }}</view>
    </view>
    <view class="buttons"
      ><button class="tool" :class="{ hot: wish.saved }" @click="emit('action', 'save')">
        <AppIcon name="star" :active="wish.saved" :size="25" />{{ wish.saved ? '已收藏' : '收藏' }}
      </button>
      <button class="tool share" @click="emit('action', 'share')">
        <view class="symbol"><view class="node" /><view class="node" /><view class="node" /></view
        >分享心愿
      </button>
    </view>
    <view class="links"
      ><button v-if="!wish.ordinary" class="link" @click="emit('action', 'rules')">活动规则</button
      ><button class="link" @click="emit('action', 'more')">更多操作</button></view
    >
  </view>
  <template v-if="!wish.ordinary">
    <view v-if="owner && !opened" class="hint">
      <view class="eye"><AppIcon name="eye" :size="26" /></view>
      <view
        ><text class="strong">这是你自己的任务盒。</text>卡片内容对你也保密，{{
          campaign.dayLabel
        }}才能拆开。
        <button class="other" @click="emit('action', 'plaza')">去广场给别人的盒子挂一张 ›</button>
      </view>
    </view>
    <template v-if="!opened">
      <button class="main" :disabled="owner || personal >= 2" @click="emit('action', 'hang')">
        {{
          owner
            ? '不能给自己的任务盒挂卡'
            : personal >= 2
              ? '已挂满 2 张任务卡'
              : '挂一张' + campaign.cardName
        }}
      </button>
      <view v-if="!owner" class="quota">每人最多 2 张 · 还可投 {{ 2 - personal }} 张</view>
    </template>
    <button v-if="!owner && personal" class="records" @click="emit('action', 'mine')">
      查看我的卡（{{ personal }}） ›
    </button>
  </template>
</template>
<style scoped lang="scss">
@use './paper' as p;
.post {
  @include p.surface;
  padding: 32rpx 32rpx 12rpx;
}
.who,
.stats,
.buttons,
.links,
.hint {
  display: flex;
  align-items: center;
}
.who {
  gap: 18rpx;
}
.avatar {
  width: 76rpx;
  height: 76rpx;
  border-radius: 50%;
  position: relative;
  overflow: hidden;
}
.art {
  position: absolute;
  right: -6%;
  top: 0;
  width: 218%;
  height: 102%;
  opacity: 0.68;
  filter: saturate(0.57);
}
.person {
  flex: 1;
  overflow-wrap: anywhere;
}
.author {
  font-size: 29rpx;
  font-weight: 750;
  line-height: 39rpx;
}
.id {
  display: block;
  color: #a5afb8;
  font-size: 22rpx;
  line-height: 32rpx;
  margin-top: 7rpx;
}
.more,
.tool,
.link,
.other,
.records,
.counter {
  @include p.action;
}
.more {
  width: 60rpx;
  height: 76rpx;
  gap: 6rpx;
}
.point {
  background: #aab2ba;
  height: 8rpx;
  width: 8rpx;
  border-radius: 50%;
}
.headline {
  font-size: 42rpx;
  font-weight: 750;
  line-height: 58rpx;
  margin: 28rpx 0 13rpx;
  overflow-wrap: anywhere;
}
.body {
  color: #535f69;
  line-height: 45rpx;
  font-size: 26rpx;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.topic {
  font-size: 24rpx;
  font-weight: 700;
  margin: 19rpx 0 26rpx;
  color: #b74632;
  line-height: 38rpx;
}
.meta {
  color: #9ba5ad;
  font-size: 23rpx;
  line-height: 40rpx;
  margin: 18rpx 0 20rpx;
}
.stats {
  border-top: 2rpx solid #f2ede7;
  gap: 29rpx;
  color: #909aa3;
  font-size: 23rpx;
  min-height: 84rpx;
  flex-wrap: wrap;
}
.counter {
  gap: 9rpx;
  min-height: 80rpx;
}
.doc {
  width: 19rpx;
  height: 22rpx;
  border: 2rpx solid;
  border-radius: 4rpx;
  position: relative;
}
.doc::before,
.doc::after {
  content: '';
  position: absolute;
  top: 4rpx;
  left: 3rpx;
  width: 9rpx;
  border-top: 2rpx solid;
}
.doc::after {
  top: 9rpx;
  width: 6rpx;
}
.buttons {
  gap: 18rpx;
}
.tool {
  height: 80rpx;
  border: 2rpx solid #ede4da;
  gap: 11rpx;
  border-radius: 22rpx;
  color: #63707a;
  width: 184rpx;
  font-size: 25rpx;
}
.hot {
  color: #c95137;
}
.share {
  flex: 1;
}
.symbol {
  position: relative;
  width: 24rpx;
  height: 24rpx;
}
.node {
  position: absolute;
  width: 9rpx;
  height: 9rpx;
  border-radius: 50%;
  border: 2rpx solid;
  left: 0;
  top: 8rpx;
}
.node:nth-child(2),
.node:nth-child(3) {
  left: 14rpx;
  top: 0;
}
.node:nth-child(3) {
  top: 15rpx;
}
.node:nth-child(2)::before,
.node:nth-child(3)::before {
  position: absolute;
  content: '';
  width: 10rpx;
  border-top: 2rpx solid;
  left: -11rpx;
  top: 5rpx;
  transform: rotate(-28deg);
}
.node:nth-child(3)::before {
  top: -1rpx;
  transform: rotate(28deg);
}
.links {
  justify-content: space-between;
  margin-top: 11rpx;
}
.link {
  height: 68rpx;
  color: #c94b31;
  font-size: 23rpx;
  padding: 0 12rpx;
}
.hint {
  gap: 16rpx;
  background: #fdfaf5;
  border: 2rpx dashed #eed7c2;
  border-radius: 22rpx;
  margin-top: 20rpx;
  padding: 20rpx 22rpx 14rpx;
  align-items: flex-start;
  font-size: 22rpx;
  color: #a48467;
  line-height: 36rpx;
}
.eye {
  flex: none;
  line-height: 34rpx;
  filter: sepia(0.8);
}
.strong {
  font-weight: 700;
  color: #9c5433;
}
.other {
  color: #c54b33;
  text-decoration: underline;
  justify-content: flex-start;
  min-height: 50rpx;
  margin-top: 12rpx;
}
.main {
  @include p.main(24rpx);
}
.quota,
.records {
  font-size: 23rpx;
  color: #a17b5f;
  text-align: center;
  margin-top: 10rpx;
}
.records {
  color: #b44b34;
  width: 100%;
  min-height: 66rpx;
}
</style>

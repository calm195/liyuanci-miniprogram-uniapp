<script setup lang="ts">
import { computed } from 'vue'
import TaskBoxSummary from './TaskBoxSummary.vue'
import ProfileAvatar from './ProfileAvatar.vue'
import UnverifiedBadge from './UnverifiedBadge.vue'
import IdentityTags from './IdentityTags.vue'
import WishImages from './WishImages.vue'
import AppIcon from './AppIcon.vue'
import { campuses, type WishPublicContent } from '@/types/wish'
import { displayDate } from '@/utils/time'
const props = defineProps<{
  post: WishPublicContent
  title: string
  body: string
  contentNotice?: string
  opened: boolean
}>()
const emit = defineEmits<{ open: [] }>()
const campus = computed(() => campuses.find((c) => c.value === props.post.campus)?.label)
</script>
<template>
  <view class="wish" role="link" @click="emit('open')">
    <view class="top">
      <ProfileAvatar :src="post.author?.avatar_url" :size="68" />
      <view class="author"
        ><view>{{ post.author?.nickname || '一位许愿的同学' }}</view
        ><view v-if="post.identity_mode === 'semi'" class="by">匿名华工人</view
        ><view v-else-if="post.author?.display_id" class="by"
          >ID {{ post.author.display_id }}</view
        ></view
      >
      <UnverifiedBadge v-if="post.author_unverified" />
      <view class="tag">{{ post.task_box_category?.trim() || '任务盒' }}</view>
    </view>
    <IdentityTags
      v-if="post.author?.identity_tags || post.author?.grade_label"
      :tags="post.author.identity_tags"
      :grade-label="post.author.grade_label"
    />
    <view class="wish-title">{{ title || '未命名心愿' }}</view>
    <view class="desc">{{ body }}</view>
    <WishImages v-if="post.images?.length" :images="post.images" :wish-id="post.id" compact />
    <view class="mini"
      ><TaskBoxSummary
        :data="post"
        :name="post.task_box_event_name"
        :opens-at="post.task_box_opens_at"
        compact
        :opened="opened"
    /></view>
    <view v-if="contentNotice" class="ui-meta">{{ contentNotice }}</view>
    <view class="stats">
      <view v-if="campus" class="stat"><AppIcon name="pin" :size="21" />{{ campus }}</view>
      <view class="stat"
        ><AppIcon name="clock" :size="21" />{{
          opened
            ? '已开盒'
            : post.task_box_phase === 'paused'
              ? '已停收'
              : '截止 ' + displayDate(post.task_box_opens_at)
        }}</view
      >
      <view class="stat"><view class="doc" />任务卡 {{ post.task_count ?? '—' }}</view>
      <view v-if="post.view_count !== undefined" class="stat"
        ><AppIcon name="eye" :size="21" />{{ post.view_count }}</view
      >
    </view>
  </view>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.top,
.stat,
.stats {
  display: flex;
  align-items: center;
}
.wish {
  color: #222a32;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.tag {
  max-width: 42%;
}
.wish {
  @include p.surface;
  padding: 28rpx 30rpx 27rpx;
  margin-bottom: 24rpx;
}
.top {
  gap: 18rpx;
  min-height: 81rpx;
}
.author {
  flex: 1;
  font-weight: 700;
  font-size: 28rpx;
  line-height: 38rpx;
}
.by,
.stats {
  font-weight: 400;
  color: #a5afb8;
  font-size: 21rpx;
  line-height: 32rpx;
}
.by {
  margin-top: 8rpx;
}
.tag {
  font-size: 20rpx;
  color: #ce5037;
  padding: 6rpx 16rpx;
  border-radius: 16rpx;
  background: #fbf0ea;
}
.wish-title {
  font-size: 32rpx;
  font-weight: 750;
  line-height: 46rpx;
  margin: 22rpx 0 9rpx;
  word-break: break-all;
}
.desc {
  font-size: 25rpx;
  line-height: 40rpx;
  color: #707a82;
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow-wrap: anywhere;
}
.mini {
  margin-top: 21rpx;
}
.stats {
  margin-top: 22rpx;
  border-top: 2rpx solid #f2ede7;
  padding-top: 18rpx;
  gap: 25rpx;
  flex-wrap: wrap;
}
.stat {
  gap: 7rpx;
}
.doc {
  width: 17rpx;
  height: 17rpx;
  border: 2rpx solid;
  border-radius: 3rpx;
  position: relative;
}
.doc::before,
.doc::after {
  content: '';
  position: absolute;
  top: 3rpx;
  left: 2rpx;
  width: 9rpx;
  border-top: 1.5rpx solid;
}
.doc::after {
  top: 7rpx;
  width: 6rpx;
}
</style>

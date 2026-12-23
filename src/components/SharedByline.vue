<script setup lang="ts">
import { shareDate } from '@/utils/share-content'
import UnverifiedBadge from './UnverifiedBadge.vue'
defineProps<{
  author?: string
  profileId?: string
  date?: string | null
  label: string
  unverified?: boolean
  avatar?: string
}>()
</script>
<template>
  <view class="byline">
    <image
      :src="avatar || '/static/illustrations/profile-koi.png'"
      class="avatar"
      mode="aspectFill"
    />
    <view class="who">
      <navigator
        v-if="profileId"
        class="author"
        :url="'/pages/public-profile/index?id=' + encodeURIComponent(profileId)"
        >{{ author || '查看公开主页' }}</navigator
      >
      <text v-else class="name">{{ author || '匿名同学' }}</text
      ><UnverifiedBadge v-if="unverified" />
      <view v-if="date" class="when">{{ shareDate(date, true) }}</view>
    </view>
    <text class="category">{{ label }}</text>
  </view>
</template>
<style scoped>
.byline {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 24rpx;
  width: 100%;
  font-size: 27rpx;
  font-weight: 650;
  line-height: 1.5;
}
.avatar {
  width: 76rpx;
  height: 76rpx;
  border-radius: 50%;
  flex: none;
}
.who {
  min-width: 0;
  overflow-wrap: anywhere;
}
.name,
.author {
  display: inline;
  margin: 0;
}
.author {
  color: var(--theme-teal);
}
.when {
  font-size: 24rpx;
  color: var(--theme-muted);
  font-weight: 400;
  line-height: 1.55;
}
.category {
  margin: 0 0 0 auto;
  flex: none;
  color: #bd4c34;
  font-size: 24rpx;
}
</style>

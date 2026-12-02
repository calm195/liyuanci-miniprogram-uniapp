<script setup lang="ts">
import { openHashtag } from '@/utils/hashtag-navigation'

defineProps<{ tags: { text: string; name: string }[]; active?: boolean }>()
</script>
<template>
  <view v-if="tags.length" class="detail-topics">
    <template v-for="tag in tags" :key="tag.name">
      <button
        v-if="active"
        class="topic-hit"
        :aria-label="'查看话题 ' + tag.text"
        @click.stop="openHashtag(tag.name)"
      >
        <text class="topic-label">{{ tag.text }}</text>
      </button>
      <text v-else class="topic-label">{{ tag.text }}</text>
    </template>
  </view>
</template>
<style scoped>
.detail-topics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 10rpx;
  min-width: 0;
}
.detail-topics .topic-hit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
  min-height: 44px;
  min-width: 44px;
  max-width: 100%;
  border: 0;
  background: transparent;
  white-space: normal;
}
.topic-hit::after {
  border: 0;
}
.detail-topics .topic-label {
  display: inline-block;
  margin: 0;
  padding: 4rpx 16rpx;
  max-width: 100%;
  border-radius: 20rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
  font-size: 24rpx;
  line-height: 1.5;
  word-break: break-all;
}
</style>

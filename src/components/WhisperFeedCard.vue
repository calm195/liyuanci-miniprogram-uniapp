<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import ContentStats from '@/components/ContentStats.vue'
import WhisperContent from '@/components/WhisperContent.vue'
import WishImages from '@/components/WishImages.vue'
import HashtagChips from '@/components/HashtagChips.vue'
import { articleTopics } from '@/utils/hashtags'
import WhisperHugButton from '@/components/WhisperHugButton.vue'
import type { PublicPost } from '@/types/whispers'

const props = defineProps<{
  post: PublicPost
  disabled?: boolean
  range?: number
  hug: (id: string) => Promise<void>
}>()
const url = computed(() => `/pages/whispers/detail?id=${encodeURIComponent(props.post.id)}`)
const topics = computed(
  () => articleTopics(props.post.title, props.post.body, props.post.topics).tags,
)
function openPost() {
  uni.navigateTo({ url: url.value })
}
</script>
<template>
  <view :id="'whisper-feed-' + post.id" class="whisper-feed-card">
    <view class="whisper-content-link" role="link" hover-class="tap-feedback" @click="openPost">
      <WhisperContent :content="post" preview feed />
    </view>
    <WishImages
      v-if="post.images?.length"
      :images="post.images"
      :whisper-post="{ id: post.id, version: post.content_version }"
    />
    <HashtagChips
      v-if="topics.length"
      :tags="topics"
      origin="whisper"
      :content-id="post.id"
      :range="range"
    />
    <view class="whisper-feed-actions">
      <WhisperHugButton :post="post" :disabled="disabled" :toggle="hug" />
      <navigator class="whisper-feed-action" :url="url">
        <AppIcon name="chat" :size="28" />
        <text>暖评 {{ post.comment_count }}</text>
      </navigator>
      <ContentStats v-if="post.view_count !== undefined" :views="post.view_count" />
      <button class="whisper-feed-action whisper-share" open-type="share" :data-post-id="post.id">
        <AppIcon name="send" :size="28" />
        <text>分享</text>
      </button>
    </view>
  </view>
</template>
<style scoped>
.whisper-feed-card {
  min-width: 0;
  padding: 28rpx;
  border: 1px solid var(--theme-line);
  border-radius: 34rpx;
  background: var(--theme-surface);
}
.whisper-feed-card .whisper-content-link {
  display: block;
  margin: 0;
  color: var(--theme-ink);
}
.whisper-feed-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 16rpx;
  margin-top: 18rpx;
  padding-top: 6rpx;
  border-top: 1px solid var(--theme-line);
}
.whisper-feed-actions .whisper-feed-action {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  min-width: 44px;
  min-height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 24rpx;
  line-height: 1.45;
  white-space: nowrap;
}
.whisper-feed-action text {
  margin: 0;
}
.whisper-feed-actions .whisper-share {
  margin-left: auto;
  color: var(--theme-teal);
  font-weight: 650;
}
.whisper-share::after {
  border: 0;
}
</style>

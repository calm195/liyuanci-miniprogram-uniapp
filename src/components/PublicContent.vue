<script setup lang="ts">
import DetailTopics from '@/components/DetailTopics.vue'
import HashtagChips from '@/components/HashtagChips.vue'
import { computed } from 'vue'
import { articleTopics } from '@/utils/hashtags'
import type { WishPublicContent } from '@/types/wish'
import { campuses, genders } from '@/types/wish'
const props = defineProps<{
  content: WishPublicContent
  kind?: 'wish' | 'story'
  compact?: boolean
  range?: number
  readOnly?: boolean
  previewUrl?: string
}>()
const storyDetail = computed(() => props.kind === 'story' && !props.compact)
const showAuthorMeta = computed(() => {
  const author = props.content.author
  if (!author || (props.readOnly && props.kind === 'story')) return false
  const tags = author.identity_tags
  return !storyDetail.value || !!(tags?.campus || tags?.gender || tags?.grade)
})
const storyFeed = computed(
  () => props.compact && props.kind === 'story' && !props.readOnly && !!props.previewUrl,
)
const article = computed(() =>
  articleTopics(
    props.content.title || '',
    props.content.body,
    props.content.topics,
    props.content.inherited_topics,
  ),
)
const topics = computed(() => (storyFeed.value ? article.value.tags : []))
const displayedBody = computed(() =>
  props.kind === 'story' ? article.value.body : props.content.body,
)
</script>
<template>
  <view class="content" :class="{ article: storyDetail }">
    <navigator
      v-if="storyFeed && displayedBody"
      class="content-body content-preview"
      hover-class="tap-feedback"
      :url="previewUrl"
      >{{ displayedBody }}</navigator
    >
    <view
      v-else-if="!storyFeed && displayedBody"
      class="content-body"
      :class="{ 'content-preview': compact }"
      >{{ displayedBody }}</view
    >
    <DetailTopics v-if="storyDetail" :tags="article.tags" :active="!readOnly" article />
    <HashtagChips
      v-if="topics.length"
      :tags="topics"
      origin="story"
      :content-id="content.id"
      :range="range"
    />
    <view v-if="content.notice_text" class="content-notices">
      <text>{{ content.notice_text }}</text>
    </view>
    <slot name="summary" />
    <view v-if="content.author && showAuthorMeta" class="content-meta">
      <navigator
        v-if="
          !storyDetail &&
          !readOnly &&
          content.author.id &&
          content.author.profile_available !== false
        "
        class="content-author"
        :url="`/pages/public-profile/index?id=${encodeURIComponent(content.author.id)}`"
        >{{ content.author.nickname || '查看公开主页' }}</navigator
      >
      <text v-else-if="!storyDetail && content.author.nickname">{{ content.author.nickname }}</text>
      <text v-if="content.author.identity_tags?.campus"
        >校区：{{
          campuses.find((item) => item.value === content.author?.identity_tags?.campus)?.label
        }}</text
      >
      <text v-if="content.author.identity_tags?.gender"
        >性别：{{
          genders.find((item) => item.value === content.author?.identity_tags?.gender)?.label
        }}</text
      >
      <text v-if="content.author.identity_tags?.grade"
        >年级：{{ content.author.grade_label || content.author.identity_tags.grade }}</text
      >
    </view>
    <view v-if="kind && !readOnly && !storyDetail" class="content-actions">
      <navigator
        class="moderation-link"
        :url="`/pages/report/index?kind=${kind}&id=${encodeURIComponent(content.id)}`"
        >举报此内容</navigator
      >
      <navigator
        v-if="content.author"
        class="moderation-link"
        :url="`/pages/blacklist/index?targetId=${encodeURIComponent(content.author.id)}&sourceId=${encodeURIComponent(content.id)}&sourceKind=${kind}`"
        >屏蔽发布者</navigator
      >
      <slot name="actions" />
    </view>
  </view>
</template>

<style scoped>
.content-body {
  display: block;
  color: var(--theme-ink);
  font-size: 28rpx;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.article .content-body {
  line-height: 1.8;
}
.content-preview {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}
.content-notices,
.content-meta,
.content-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8rpx 20rpx;
  margin-top: 12rpx;
  font-size: 24rpx;
  color: var(--theme-muted);
}
.content-author {
  color: var(--theme-teal);
  font-weight: 600;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import UnverifiedBadge from '@/components/UnverifiedBadge.vue'
import { guideCategoryLabel, type GuideCard } from '@/api/guides'
import { guideImageUrl } from '@/utils/guide-images'

const props = defineProps<{ item: GuideCard; recommended?: boolean }>()
const thumbnailFailed = ref(false)
const image = computed(() => {
  const cover = props.item.cover
  return cover
    ? guideImageUrl(cover, 'thumbnail', { kind: 'public', guideId: props.item.id }, [cover.id])
    : ''
})
watch([image, () => props.item.public_revision], () => (thumbnailFailed.value = false))
const category = computed(() => guideCategoryLabel(props.item.category))
</script>
<template>
  <navigator
    class="guide-card ui-section"
    :url="'/pages/guides/detail?id=' + encodeURIComponent(item.id)"
  >
    <view class="guide-card-copy">
      <text v-if="!recommended" class="category-pill">{{ category }}</text>
      <text class="ui-section-title guide-title">{{ item.title }}</text>
      <view class="guide-author" :class="{ 'recommended-byline': recommended }">
        <text class="ui-meta" :class="{ 'recommended-author-name': recommended }">{{
          item.author?.label || '同学'
        }}</text>
        <text v-if="recommended" class="category-pill recommended-category">{{ category }}</text>
        <UnverifiedBadge v-if="item.author_unverified" />
      </view>
      <text v-if="item.revision_pending" class="guide-review">新版本审核中</text>
    </view>
    <image
      v-if="image && !thumbnailFailed"
      class="guide-thumbnail"
      :src="image"
      mode="aspectFill"
      @error="thumbnailFailed = true"
    />
    <view v-else class="guide-placeholder" aria-hidden="true"
      ><AppIcon name="book" :size="44"
    /></view>
  </navigator>
</template>
<style scoped>
.guide-card {
  display: flex;
  gap: 20rpx;
  margin-bottom: 18rpx;
  align-items: center;
  min-width: 0;
}
.guide-card-copy {
  display: grid;
  flex: 1;
  min-width: 0;
  justify-items: start;
  gap: 6rpx;
}
.guide-author {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10rpx;
}
.recommended-byline {
  max-width: 100%;
  flex-wrap: nowrap;
}
.recommended-author-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.recommended-category {
  flex-shrink: 0;
  white-space: nowrap;
}
.guide-title {
  overflow-wrap: anywhere;
  word-break: break-word;
}
.guide-review {
  color: var(--theme-brand);
  font-size: 22rpx;
}
.guide-thumbnail,
.guide-placeholder {
  width: 132rpx;
  height: 132rpx;
  flex: 0 0 132rpx;
  border-radius: 16rpx;
}
.guide-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--theme-mint);
  color: var(--theme-teal);
}
</style>

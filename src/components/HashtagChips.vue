<script setup lang="ts">
import { computed } from 'vue'
import { openHashtag, useHashtagCardExpansion } from '@/utils/hashtag-navigation'
import type { HashtagKind } from '@/utils/hashtags'

const props = defineProps<{
  tags: { text: string; name: string }[]
  origin: HashtagKind
  contentId: string
  range?: number
}>()
const expanded = useHashtagCardExpansion(props)
const visible = computed(() => (expanded.value ? props.tags : props.tags.slice(0, 2)))
</script>

<template>
  <view v-if="tags.length" class="hashtag-chips">
    <button
      v-for="tag in visible"
      :key="tag.name"
      class="hashtag-target"
      :aria-label="'查看话题 ' + tag.text"
      @click.stop="openHashtag(tag.name, origin, range, contentId)"
    >
      <text class="hashtag-pill">{{ tag.text }}</text>
    </button>
    <button
      v-if="tags.length > 2"
      class="hashtag-target hashtag-more"
      :aria-expanded="expanded"
      :aria-label="expanded ? '收起更多话题' : '展开另外 ' + (tags.length - 2) + ' 个话题'"
      @click.stop="expanded = !expanded"
    >
      <text class="hashtag-pill">{{ expanded ? '收起' : '+' + (tags.length - 2) }}</text>
    </button>
  </view>
</template>

<style scoped>
.hashtag-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 12rpx;
  min-width: 0;
}
.hashtag-chips .hashtag-target {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  max-width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  white-space: normal;
  text-align: left;
}
.hashtag-target::after {
  border: 0;
}
.hashtag-target .hashtag-pill {
  display: block;
  box-sizing: border-box;
  max-width: 100%;
  margin: 0;
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
  font-size: 25rpx;
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
  word-break: break-all;
}
.hashtag-more .hashtag-pill {
  color: var(--theme-muted);
  background: var(--theme-canvas);
}
</style>

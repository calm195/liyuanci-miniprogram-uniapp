<script setup lang="ts">
import type { HotContentEntry } from '@/api/hot-content'
import { publicWishCard } from '@/api/wishes'
import AppIcon from '@/components/AppIcon.vue'
import WishPreview from '@/components/WishPreview.vue'
import WhisperContent from '@/components/WhisperContent.vue'

defineProps<{ items: HotContentEntry[]; busy: boolean; error: string }>()
</script>

<template>
  <view class="hot-list">
    <template v-for="item in items" :key="item.id">
      <WishPreview
        v-if="item.kind === 'wish'"
        :wish="publicWishCard(item.content)"
        compact
        read-only
      />
      <navigator
        v-else
        :url="`/pages/whispers/detail?id=${encodeURIComponent(item.id)}`"
        class="ui-section hot-whisper-card"
        hover-class="tap-feedback"
      >
        <WhisperContent :content="item.content" preview />
        <view class="card-meta">
          <AppIcon name="heart" :size="28" />
          <text class="ui-text">
            {{ item.content.hug_count }} 个抱抱 · {{ item.content.comment_count }} 条暖评
          </text>
        </view>
      </navigator>
    </template>
    <view v-if="busy || error || !items.length" class="ui-state">
      <text class="ui-copy">{{ busy ? '正在加载热点…' : error || '这周暂时没有上榜内容' }}</text>
    </view>
  </view>
</template>

<style scoped>
.hot-whisper-card {
  color: var(--theme-ink);
}
</style>

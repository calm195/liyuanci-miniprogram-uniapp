<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, ref, watch } from 'vue'
import GuideBody from '@/components/GuideBody.vue'
import { guideCategoryLabel, type GuideVersionSnapshot } from '@/api/guides'

const props = defineProps<{
  submitted?: GuideVersionSnapshot | null
  published?: GuideVersionSnapshot | null
  publicVisible?: boolean
  reading?: boolean
  missing?: Record<string, string[]>
}>()
const emit = defineEmits<{
  reload: []
  invalidated: [side: 'submitted' | 'published', id: string, status: number]
}>()
const active = ref<'submitted' | 'published'>('submitted')
const snapshot = computed(() => (active.value === 'submitted' ? props.submitted : props.published))
watch(
  () => props.submitted?.revision,
  (next, previous) => {
    if (next !== undefined && previous !== undefined && next !== previous)
      active.value = 'submitted'
  },
)
</script>

<template>
  <view class="review-versions">
    <view class="review-tabs">
      <button
        class="review-tab"
        :class="{ 'is-active': active === 'submitted' }"
        :aria-pressed="active === 'submitted'"
        @click="active = 'submitted'"
      >
        送审版本
      </button>
      <button
        class="review-tab"
        :class="{ 'is-active': active === 'published' }"
        :aria-pressed="active === 'published'"
        @click="active = 'published'"
      >
        公开版本
      </button>
    </view>
    <view v-if="snapshot && !reading" class="review-card">
      <text v-if="active === 'published' && publicVisible === false" class="review-hidden">
        该版本已隐藏，读者暂不可见。
      </text>
      <text class="review-category">{{ guideCategoryLabel(snapshot.category) }}</text>
      <text class="review-title" role="heading">{{ snapshot.title }}</text>
      <view class="review-document">
        <GuideBody
          :key="active + '-' + snapshot.revision"
          :blocks="snapshot.body_blocks"
          :image-ids="snapshot.image_ids"
          :images="snapshot.images"
          :version="snapshot.revision"
          :scope="{ kind: 'owner' }"
          :missing="missing?.[active]"
          identify
          @invalidated="(id, status) => emit('invalidated', active, id, status)"
        />
      </view>
    </view>
    <view v-else class="review-empty">
      <text v-if="reading">正在读取攻略版本…</text>
      <text v-else-if="active === 'published' && submitted">首次送审，暂无公开版本。</text>
      <template v-else>
        <text>暂时无法读取攻略版本。</text>
        <AutomaticRead scope="GuideReviewVersions" :enabled="true" @read="emit('reload')" />
      </template>
    </view>
  </view>
</template>

<style scoped>
.review-versions {
  display: grid;
  gap: 18rpx;
  min-width: 0;
}
.review-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8rpx;
  padding: 8rpx;
  border: 2rpx solid var(--theme-line);
  border-radius: 26rpx;
  background: var(--theme-canvas);
}
.review-versions .review-tab {
  display: flex;
  min-width: 0;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0 12rpx;
  border: 0;
  border-radius: 18rpx;
  background: transparent;
  color: var(--theme-muted);
  font-size: 27rpx;
  font-weight: 600;
  line-height: 1.3;
}
.review-versions .review-tab.is-active {
  color: var(--theme-teal);
  background: var(--theme-surface);
  box-shadow: 0 2rpx 8rpx rgba(13, 53, 53, 0.08);
}
.review-tab::after,
.review-image::after {
  display: none;
}
.review-card,
.review-empty {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 20rpx;
  padding: 28rpx;
  border: 2rpx solid var(--theme-line);
  border-radius: 28rpx;
  background: var(--theme-surface);
}
.review-document {
  width: 100%;
  min-width: 0;
}
.review-category {
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  color: var(--theme-teal);
  background: var(--theme-mint);
  font-size: 23rpx;
  font-weight: 600;
  line-height: 1.4;
}
.review-title,
.review-body {
  max-width: 100%;
  color: var(--theme-ink);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.review-title {
  font-size: 38rpx;
  font-weight: 700;
  line-height: 1.32;
}
.review-body {
  font-size: 29rpx;
  line-height: 1.75;
}
.review-hidden {
  width: 100%;
  box-sizing: border-box;
  padding: 12rpx 16rpx;
  border-radius: 12rpx;
  color: var(--theme-warning-ink);
  background: var(--theme-warning);
  font-size: 25rpx;
  line-height: 1.5;
}
.review-empty {
  color: var(--theme-muted);
  font-size: 27rpx;
  line-height: 1.5;
}
.review-images {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12rpx;
}
.review-versions .review-image {
  display: flex;
  width: 100%;
  aspect-ratio: 1;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 16rpx;
  color: var(--theme-muted);
  background: var(--theme-canvas);
  font-size: 22rpx;
  line-height: 1.4;
}
.review-image image {
  width: 100%;
  height: 100%;
}
</style>

<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import { sections } from '@/utils/share-config'
import {
  openSharedContentDestination,
  type SharedContentKind,
} from '@/utils/shared-content-navigation'

defineProps<{ kind: SharedContentKind }>()
</script>

<template>
  <view class="share-destinations">
    <button
      class="ui-button"
      :loading="isPageActionPending('share-list')"
      @click="runPageAction(() => openSharedContentDestination(kind), 'share-list')"
    >
      <AppIcon
        :name="kind === 'guide' ? 'book' : kind === 'whisper' ? 'chat' : 'fish'"
        :size="33"
      />逛逛{{ kind === 'whisper' ? '悄悄话广场' : sections[kind].name }} <text>›</text>
    </button>
    <button
      class="ui-button"
      :loading="isPageActionPending('share-home')"
      @click="runPageAction(() => openSharedContentDestination('home'), 'share-home')"
    >
      <AppIcon name="home" :size="32" />返回首页
    </button>
  </view>
</template>

<style scoped>
.share-destinations {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-bottom: 12rpx;
  padding: 0 6rpx;
}
.share-destinations .ui-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9rpx;
  color: var(--theme-teal);
  background: transparent;
  min-height: 44px;
  padding: 0;
  margin: 0;
  border: none;
  line-height: 1.4;
  font-size: 26rpx;
  font-weight: 600;
}
.ui-button::after {
  border: 0;
}
</style>

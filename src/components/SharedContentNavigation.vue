<script setup lang="ts">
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
      查看更多
    </button>
    <button
      class="ui-button"
      :loading="isPageActionPending('share-home')"
      @click="runPageAction(() => openSharedContentDestination('home'), 'share-home')"
    >
      返回首页
    </button>
  </view>
</template>

<style scoped>
.share-destinations {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-bottom: 20rpx;
}
.share-destinations .ui-button {
  flex: 1 0 auto;
  min-height: 44px;
  margin: 0;
}
</style>

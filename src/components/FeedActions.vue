<script setup lang="ts">
import FloatingActionButton from '@/components/FloatingActionButton.vue'

defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })

withDefaults(
  defineProps<{
    showRefresh?: boolean
    showCompose?: boolean
    refreshing?: boolean
    disabled?: boolean
    wide?: boolean
    plaza?: boolean
    standalone?: boolean
  }>(),
  { showCompose: true },
)
const emit = defineEmits<{ refresh: [] }>()
</script>

<template>
  <view v-if="showRefresh || showCompose">
    <view
      class="feed-actions-space"
      :class="{ 'with-two-actions': showRefresh && showCompose, 'without-tabs': standalone }"
      aria-hidden="true"
    />
    <view class="feed-actions" :class="{ 'feed-actions-wide': wide }">
      <FloatingActionButton
        v-if="showRefresh"
        :plaza="plaza"
        variant="secondary"
        :label="refreshing ? '换批中' : '换一批'"
        :disabled="disabled || refreshing"
        @click="emit('refresh')"
      >
        <template #icon>
          <view class="feed-refresh-icon" :class="{ spinning: refreshing }" aria-hidden="true" />
        </template>
      </FloatingActionButton>
      <slot v-if="showCompose" />
    </view>
  </view>
</template>

<style scoped lang="scss">
$action-gap: 9px;
$action-bottom: 136rpx;

.feed-actions-space {
  --feed-actions-clearance: 12rpx;
  height: calc(#{$floating-action-height} + var(--feed-actions-clearance));
}
.feed-actions-space.without-tabs {
  // 独立心愿页底部只有 48rpx 的页面内边距，补足到悬浮位置并留出间隔。
  --feed-actions-clearance: #{$action-bottom - 48rpx + 12rpx};
}
.feed-actions-space.with-two-actions {
  height: calc(
    #{$floating-action-height} + #{$floating-action-height} + #{$action-gap} +
      var(--feed-actions-clearance)
  );
}
.feed-actions {
  position: fixed;
  right: 28rpx;
  bottom: calc(#{$action-bottom} + env(safe-area-inset-bottom));
  z-index: 9;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: $action-gap;
  pointer-events: none;
}
.feed-actions-wide {
  --floating-action-width: #{$floating-action-wide-width};
}
.feed-refresh-icon {
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: 15px;
  height: 15px;
  border: 1.65px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  transform: rotate(-33deg);
}
.feed-refresh-icon::after {
  position: absolute;
  top: -2px;
  right: -2px;
  border-top: 3px solid transparent;
  border-bottom: 3px solid transparent;
  border-left: 5px solid currentColor;
  transform: rotate(34deg);
  content: '';
}
.feed-refresh-icon.spinning {
  animation: feed-refresh-spin 680ms linear infinite;
}
@keyframes feed-refresh-spin {
  to {
    transform: rotate(327deg);
  }
}
</style>

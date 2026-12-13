<script setup lang="ts">
import { useThemeStore } from '@/stores/theme'

defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })

defineProps<{
  showRefresh?: boolean
  refreshing?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ refresh: [] }>()
const theme = useThemeStore()
</script>

<template>
  <view class="feed-actions-space" :class="{ 'with-refresh': showRefresh }" aria-hidden="true" />
  <view class="feed-actions" :class="{ 'feed-actions-dark': theme.mode === 'dark' }">
    <button
      v-if="showRefresh"
      class="feed-refresh"
      :class="{ 'feed-refresh-disabled': disabled || refreshing }"
      :aria-label="refreshing ? '换批中' : '换一批'"
      :disabled="disabled || refreshing"
      hover-class="feed-refresh-pressed"
      @click="emit('refresh')"
    >
      <view class="feed-refresh-icon" :class="{ spinning: refreshing }" aria-hidden="true" />
      <text class="feed-refresh-label">{{ refreshing ? '换批中' : '换一批' }}</text>
    </button>
    <slot />
  </view>
</template>

<style scoped>
.feed-actions-space {
  height: 88rpx;
}
.feed-actions-space.with-refresh {
  height: calc(96rpx + 53px);
}
.feed-actions {
  position: fixed;
  right: 28rpx;
  bottom: calc(136rpx + env(safe-area-inset-bottom));
  z-index: 9;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 9px;
  pointer-events: none;
}
button.feed-refresh {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  box-sizing: border-box;
  width: 97px;
  min-height: 44px;
  margin: 0;
  padding: 0 13px;
  border: 1px solid #c7dddd;
  border-radius: 99px;
  background: #fbffff;
  color: #136970;
  box-shadow: 0 3px 13px #234a4c22;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  pointer-events: auto;
}
button.feed-refresh::after {
  border: 0;
  pointer-events: none;
}
button.feed-refresh.feed-refresh-pressed {
  background: #e5f3f1;
}
button.feed-refresh.feed-refresh-disabled {
  background: #edf7f6;
  color: #376e74;
}
.feed-actions-dark button.feed-refresh {
  border-color: var(--theme-line);
  background: var(--theme-surface);
  color: var(--theme-teal);
}
.feed-actions-dark button.feed-refresh.feed-refresh-pressed,
.feed-actions-dark button.feed-refresh.feed-refresh-disabled {
  background: var(--theme-mint);
}
.feed-refresh-label {
  margin: 0;
  line-height: 20px;
  white-space: nowrap;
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

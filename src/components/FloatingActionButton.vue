<script setup lang="ts">
import { computed } from 'vue'
import { useThemeStore } from '@/stores/theme'

defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })

const props = defineProps<{
  label: string
  plaza?: boolean
  variant?: 'primary' | 'secondary'
  url?: string
  disabled?: boolean
  loading?: boolean
}>()
const emit = defineEmits<{ click: [] }>()
const theme = useThemeStore()
const actionClass = computed(() => ({
  plaza: props.plaza,
  'floating-action-secondary': props.variant === 'secondary',
  'floating-action-dark': theme.mode === 'dark',
}))
</script>

<template>
  <navigator
    v-if="url && !disabled && !loading"
    class="floating-action"
    :class="actionClass"
    :url="url"
    :aria-label="label"
    hover-class="floating-action-pressed"
  >
    <slot name="icon" />
    <text class="floating-action-label">{{ label }}</text>
  </navigator>
  <button
    v-else
    class="floating-action"
    :class="actionClass"
    :aria-label="label"
    :disabled="disabled || loading"
    :loading="loading"
    hover-class="floating-action-pressed"
    @click="emit('click')"
  >
    <slot name="icon" />
    <text class="floating-action-label">{{ label }}</text>
  </button>
</template>

<style scoped lang="scss">
button.floating-action,
navigator.floating-action {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  box-sizing: border-box;
  width: var(--floating-action-width, #{$floating-action-width});
  height: $floating-action-height;
  margin: 0;
  padding: 0 8rpx;
  border: 1px solid transparent;
  border-radius: 999px;
  background: $color-primary;
  color: #fff;
  box-shadow: 0 8rpx 24rpx #ff4c3e38;
  font-size: 29rpx;
  font-weight: 600;
  line-height: 1.5;
  pointer-events: auto;
}
button.floating-action::after {
  border: 0;
  pointer-events: none;
}
.floating-action-label {
  margin: 0;
  text-align: center;
  white-space: nowrap;
}
.floating-action.floating-action-pressed {
  opacity: 0.85;
}
button.floating-action[disabled] {
  opacity: 0.6;
}
.floating-action.floating-action-secondary {
  border-color: #c7dddd;
  background: #fbffff;
  color: #136970;
  box-shadow: 0 3px 13px #234a4c22;
}
.floating-action.floating-action-secondary.floating-action-pressed {
  background: #e5f3f1;
  opacity: 1;
}
button.floating-action.floating-action-secondary[disabled] {
  background: #edf7f6;
  color: #376e74;
}
.floating-action.floating-action-secondary.floating-action-dark {
  border-color: var(--theme-line);
  background: var(--theme-surface);
  color: var(--theme-teal);
}
.floating-action.floating-action-secondary.floating-action-dark.floating-action-pressed,
button.floating-action.floating-action-secondary.floating-action-dark[disabled] {
  background: var(--theme-mint);
}

/* #ifdef H5 */
navigator.floating-action :deep(.navigator-wrap) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: inherit;
}
/* #endif */
.floating-action.plaza {
  width: auto;
  height: 79rpx;
  padding: 0 33rpx;
  background: #d16349;
  font-size: 26rpx;
  font-weight: 650;
  box-shadow: 0 9rpx 28rpx #55311b20;
}
.floating-action.plaza.floating-action-secondary {
  height: 65rpx;
  padding: 0 26rpx;
  font-size: 23rpx;
  font-weight: 400;
  color: #64717a;
  background: #fff;
  border: 2rpx solid #eee5da;
}
</style>

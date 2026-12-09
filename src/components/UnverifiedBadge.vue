<template>
  <text class="unverified-badge">未认证</text>
</template>

<style scoped>
.unverified-badge {
  display: inline-block;
  flex-shrink: 0;
  width: fit-content;
  margin: 0;
  padding: 2rpx 10rpx;
  border: 1px solid var(--theme-line);
  border-radius: 8rpx;
  background: var(--theme-canvas);
  color: var(--theme-muted);
  font-size: 22rpx;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}
</style>

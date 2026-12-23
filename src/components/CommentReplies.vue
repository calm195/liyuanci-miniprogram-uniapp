<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
const props = defineProps<{
  expanded: boolean
  loading?: boolean
  hasMore?: boolean
  retry?: boolean
  managedRetry?: boolean
}>()
const emit = defineEmits<{ more: [] }>()
function more() {
  if (props.expanded && !props.loading && (props.hasMore || props.retry)) emit('more')
}
</script>
<template>
  <!-- 只控制展示，已读分页和回复草稿仍由业务层保留。 -->
  <view v-show="expanded" class="comment-reply-list">
    <slot />
    <!-- 每条根评论独立退避，收起或成功后重置。由列表管理时不重复发起请求。 -->
    <AutomaticRead
      v-if="!managedRetry"
      :enabled="!!(expanded && retry)"
      :busy="!!loading"
      @read="more()"
    />
    <view v-if="loading || hasMore || retry" class="comment-reply-footer">
      <text v-if="loading" class="comment-reply-loading">正在读取回复…</text>
      <button v-if="!loading && !retry && hasMore" class="comment-reply-more" @click="more">
        更多回复
      </button>
    </view>
  </view>
</template>
<style scoped>
.comment-reply-list {
  margin: 16rpx 0 0 88rpx;
  padding: 0 22rpx;
  border-radius: 28rpx;
  background: var(--theme-comment-soft);
}
.comment-reply-footer {
  display: flex;
  justify-content: flex-end;
  margin-top: 4rpx;
}
.comment-reply-footer .comment-reply-more,
.comment-reply-loading {
  display: inline-flex;
  align-items: center;
  width: auto;
  margin: 0;
  padding: 4rpx 0;
  min-height: 76rpx;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--theme-teal);
  font-size: 26rpx;
  line-height: 1.5;
}
.comment-reply-more::after {
  border: 0;
}
.comment-reply-loading {
  margin: 0;
  color: var(--theme-muted);
}
</style>

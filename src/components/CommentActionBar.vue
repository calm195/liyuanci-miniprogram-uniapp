<script setup lang="ts">
// 权限与目标由业务层决定，公共操作栏只展示允许的动作并通知调用方。
const props = defineProps<{
  nested?: boolean
  canReply?: boolean
  replyDisabled?: boolean
  canExpand?: boolean
  expanded?: boolean
  replyCount?: number
  expandDisabled?: boolean
  reportUrl?: string
  canBlock?: boolean
  blockDisabled?: boolean
  blockLoading?: boolean
}>()
const emit = defineEmits<{ reply: []; toggle: []; block: [] }>()
function reply() {
  if (props.canReply && !props.replyDisabled) emit('reply')
}
function toggle() {
  if (props.canExpand && !props.expandDisabled) emit('toggle')
}
function block() {
  if (props.canBlock && !props.blockDisabled && !props.blockLoading) emit('block')
}
// 次要治理操作通过微信原生菜单展开。返回时重查当前权限，不能沿用旧目标。
function showOptions() {
  const url = props.reportUrl
  const actions: string[] = []
  if (url) actions.push('举报')
  if (props.canBlock && !props.blockDisabled && !props.blockLoading) actions.push('屏蔽发布者')
  if (!actions.length) return
  uni.showActionSheet({
    itemList: actions,
    success: ({ tapIndex }) => {
      if (actions[tapIndex] === '举报' && url && props.reportUrl === url) uni.navigateTo({ url })
      if (actions[tapIndex] === '屏蔽发布者') block()
    },
  })
}
</script>
<template>
  <view
    v-if="canReply || canExpand || reportUrl || canBlock"
    class="comment-action-bar"
    :class="{ nested }"
  >
    <button v-if="canReply" class="comment-action reply" :disabled="replyDisabled" @click="reply">
      回复
    </button>
    <button
      v-if="reportUrl || canBlock"
      aria-label="更多评论操作"
      class="comment-action options"
      :disabled="!reportUrl && (blockDisabled || blockLoading)"
      :loading="blockLoading"
      @click="showOptions"
    >
      ···
    </button>
    <button
      v-if="canExpand"
      class="comment-action expander"
      :disabled="expandDisabled"
      :aria-expanded="!!expanded"
      @click="toggle"
    >
      {{ expanded ? '收起回复' : replyCount ? `展开 ${replyCount} 条回复` : '展开回复' }}
      <view class="chevron" :class="{ up: expanded }" />
    </button>
  </view>
</template>
<style scoped>
.comment-action-bar,
.comment-action {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0;
}
.comment-action-bar .comment-action {
  justify-content: center;
  flex: none;
  width: auto;
  min-width: 84rpx;
  min-height: 76rpx;
  border: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 26rpx;
  font-weight: 550;
  line-height: 1.45;
}
.comment-action-bar .reply,
.comment-action-bar .options {
  margin-top: -14rpx;
}
.nested .reply {
  min-width: 64rpx;
}
.comment-action-bar .options {
  min-width: 48rpx;
  letter-spacing: 2rpx;
  font-weight: 700;
}
.comment-action-bar .expander {
  color: var(--theme-teal);
  gap: 16rpx;
}
.chevron {
  width: 14rpx;
  height: 14rpx;
  margin-top: -6rpx;
  border: solid currentColor;
  border-width: 0 3rpx 3rpx 0;
  transform: rotate(45deg);
}
.chevron.up {
  transform: rotate(225deg);
  margin-top: 6rpx;
}
.comment-action::after {
  border: 0;
}
</style>

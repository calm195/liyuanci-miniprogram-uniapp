<script setup lang="ts">
import { getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import ProfileAvatar from './ProfileAvatar.vue'
import CommentTime from './CommentTime.vue'
import IdentityTags from '@/components/IdentityTags.vue'
import CommentActionBar from './CommentActionBar.vue'
import type { IdentityTags as Tags } from '@/types/wish'
const props = defineProps<{
  canReply?: boolean
  replyDisabled?: boolean
  reportUrl?: string
  canBlock?: boolean
  blockDisabled?: boolean
  blockLoading?: boolean
  divided?: boolean
  avatar?: string
  tombstone?: boolean
  label: string
  commentId?: string
  highlighted?: boolean
  body?: string | null
  contentNotice?: string | null
  author?: boolean
  authorUnverified?: boolean
  time?: string | null
  replyTo?: string
  nested?: boolean
  tags?: Tags | null
}>()
const component = getCurrentInstance()?.proxy
const emit = defineEmits<{ revealed: [id: string]; reply: []; block: [] }>()
const arrived = ref(false)
let scrollRun = 0
function reveal() {
  const run = ++scrollRun
  arrived.value = false
  const id = props.commentId
  if (!id || !props.highlighted || !component) return
  const active = () => run === scrollRun && props.highlighted && props.commentId === id
  function check(retries: number) {
    if (!active() || !component) return
    const query = uni.createSelectorQuery().in(component)
    let top: number | undefined
    let viewTop = 0
    query.select('#comment-' + id).boundingClientRect((rect) => {
      if (rect && !Array.isArray(rect)) top = rect.top
    })
    query.selectViewport().scrollOffset((offset) => {
      if (offset && !Array.isArray(offset)) viewTop = offset.scrollTop ?? 0
    })
    query.exec(() => {
      if (!active()) return
      if (top !== undefined && top >= 0 && top < uni.getWindowInfo().windowHeight - 24) {
        arrived.value = true
        emit('revealed', id!)
      } else if (retries > 0) {
        if (top !== undefined)
          uni.pageScrollTo({ scrollTop: Math.max(0, viewTop + top - 24), duration: 120 })
        globalThis.setTimeout(() => check(retries - 1), 200)
      }
    })
  }
  void nextTick(() => check(4))
}
onMounted(reveal)
watch(() => props.highlighted, reveal)
onUnmounted(() => scrollRun++)
</script>
<template>
  <view
    :id="commentId ? 'comment-' + commentId : undefined"
    class="comment-thread"
    :class="{ nested, highlighted, divided }"
  >
    <text v-if="tombstone" class="deleted">该评论已删除</text>
    <template v-else>
      <view class="comment-heading">
        <ProfileAvatar :key="avatar" :src="avatar" :size="nested ? 58 : 74" />
        <view class="byline">
          <view class="byline-row">
            <text class="comment-name">{{ label || '同学' }}</text>
            <text v-if="author" class="author-label">帖主</text>
            <text v-if="authorUnverified" class="author-label">未认证</text>
            <text v-if="arrived" class="author-label fresh">刚发表</text>
          </view>
          <CommentTime :time="time" />
        </view>
        <CommentActionBar
          v-if="canReply || canBlock || reportUrl"
          :can-reply="canReply"
          :reply-disabled="replyDisabled"
          :nested="nested"
          :can-block="canBlock"
          :report-url="reportUrl"
          :block-disabled="blockDisabled"
          :block-loading="blockLoading"
          @reply="emit('reply')"
          @block="emit('block')"
        />
      </view>
      <view class="comment-content">
        <text v-if="replyTo" class="reply-label">回复 {{ replyTo }}</text
        ><text class="comment-body">{{ body || '该评论已不可查看' }}</text>
        <IdentityTags v-if="tags" :tags="tags" comment />
        <text v-if="contentNotice" class="comment-notice">{{ contentNotice }}</text>
      </view>
    </template>
    <view v-if="$slots.actions" class="comment-actions"><slot name="actions" /></view>
    <slot />
  </view>
</template>
<style scoped>
.comment-thread {
  padding: 24rpx 0 20rpx;
  color: var(--theme-ink);
  min-width: 0;
}
.divided {
  border-top: 1px solid var(--theme-comment-line);
}
.highlighted {
  padding-inline: 16rpx;
  border-radius: 26rpx;
  background: var(--theme-mint);
}
.comment-heading,
.byline-row {
  display: flex;
  gap: 20rpx;
  align-items: center;
  min-width: 0;
}
.comment-heading {
  align-items: flex-start;
}
.comment-thread text {
  margin-bottom: 0;
}
.byline {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}
.byline-row {
  gap: 10rpx;
  margin-bottom: 4rpx;
  font-weight: 640;
  font-size: 28rpx;
  line-height: 1.43;
}
.nested .byline-row {
  font-size: 26rpx;
}
.comment-name,
.reply-label {
  min-width: 0;
  max-width: 12em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.author-label {
  flex: none;
  padding: 4rpx 12rpx;
  border-radius: 10rpx;
  color: var(--theme-comment-hot);
  background: var(--theme-comment-peach);
  font-weight: 500;
  font-size: 22rpx;
  line-height: 1.4;
}
.author-label.fresh {
  color: var(--theme-teal);
  background: var(--theme-mint);
}
.comment-content {
  margin: 12rpx 0 0 92rpx;
  line-height: 1.64;
  font-size: 28rpx;
  letter-spacing: 0.005em;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.comment-body {
  display: inline;
  white-space: pre-wrap;
}
.reply-label {
  display: inline-block;
  max-width: 72%;
  vertical-align: bottom;
  color: var(--theme-teal);
  margin-right: 10rpx;
}
.deleted,
.comment-notice {
  display: block;
  color: var(--theme-muted);
  font-size: 24rpx;
  line-height: 1.5;
}
.comment-actions {
  margin-left: 92rpx;
}
.nested .comment-content,
.nested .comment-actions {
  margin-left: 78rpx;
}
@media (max-width: 355px) {
  .comment-heading {
    gap: 12rpx;
  }
  .byline-row {
    gap: 6rpx;
  }
  .author-label {
    padding-inline: 6rpx;
  }
}
</style>

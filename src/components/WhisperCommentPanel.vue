<script setup lang="ts">
import CommentThread from '@/components/CommentThread.vue'
import WhisperCommentEditor from '@/components/WhisperCommentEditor.vue'
import WhisperReplies from '@/components/WhisperReplies.vue'
import type { CommentWindow } from '@/composables/use-comment-location'
import type { useWhisperCommentEditor } from '@/composables/use-whisper-comment-editor'
import type { PublicComment, PublicPost } from '@/types/whispers'
import { canWhisperAction } from '@/utils/whispers'

defineProps<{
  post: PublicPost
  comments: PublicComment[]
  location?: CommentWindow<PublicComment>
  highlighted?: string
  editor: ReturnType<typeof useWhisperCommentEditor>
  canWrite: boolean
  loginRequired?: boolean
  needsVerification: boolean
  canBlock: boolean
  loading: boolean
  hasMore: boolean
  disabled: boolean
  error: string
  openComment: (
    rootId?: string,
    replyId?: string,
    commentId?: string,
    label?: string,
  ) => Promise<void>
  openVerification: () => void
  loadMore: () => Promise<void>
  reload: () => Promise<void>
  block: (comment: PublicComment) => Promise<void>
}>()
const emit = defineEmits<{ revealed: [id: string] }>()
</script>
<template>
  <view class="whisper-comment-panel comment-panel">
    <view class="ce-heading">
      <view class="ce-title" role="heading"
        ><text>暖评</text><text class="ce-count">{{ post.comment_count }}</text></view
      >
      <button
        v-if="canWrite && !editor.expanded.value"
        class="ce-link ce-write"
        :disabled="disabled"
        :loading="isPageActionPending('whisper-inline-compose')"
        @click="
          runPageAction(
            () => (editor.body.value ? editor.reopen() : openComment()),
            'whisper-inline-compose',
          )
        "
      >
        {{ loginRequired ? '登录后写暖评' : editor.body.value ? '继续编辑' : '写暖评' }}
      </button>
      <button
        v-else-if="needsVerification"
        class="ce-link ce-write"
        :disabled="disabled"
        @click="openVerification"
      >
        认证后写暖评
      </button>
    </view>
    <text v-if="!post.comments_open" class="ce-meta"> 评论已关闭，已公开的暖评仍可查看。 </text>

    <CommentThread
      v-for="comment in comments"
      :key="comment.id"
      :comment-id="comment.id"
      :avatar="comment.avatar_url"
      :tombstone="comment.tombstone"
      :highlighted="highlighted === comment.id"
      :label="comment.identity?.label"
      :body="comment.body"
      :content-notice="comment.notice_text"
      :author="comment.identity?.is_author"
      :author-unverified="comment.author_unverified"
      :time="comment.published_at"
      :can-reply="!!(canWrite && post.comments_open && comment.body && !comment.tombstone)"
      :report-url="
        canWhisperAction('PublicComment', comment, 'whisperReportCreate')
          ? `/pages/whispers/report?kind=whisper_comment&id=${encodeURIComponent(comment.id)}&postId=${encodeURIComponent(comment.post_id)}`
          : undefined
      "
      :can-block="!comment.tombstone && !comment.viewer_is_author && canBlock"
      :block-disabled="disabled"
      :block-loading="isPageActionPending('whisper-comment-block:' + comment.id)"
      :tags="comment.identity?.tags"
      @reply="openComment(comment.id, comment.id, undefined, comment.identity?.label)"
      @block="runPageAction(() => block(comment), 'whisper-comment-block:' + comment.id)"
      @revealed="emit('revealed', $event)"
    >
      <WhisperReplies
        :post="post"
        :root="comment"
        :highlighted="highlighted"
        :location="location?.root_id === comment.id ? location : undefined"
        :editor="editor"
        :can-write="canWrite"
        @reply="(rootId, replyId, label) => openComment(rootId, replyId, undefined, label)"
        @revealed="emit('revealed', $event)"
      />
    </CommentThread>
    <text v-if="loading && !comments.length" class="ce-meta">正在加载暖评…</text>
    <text v-else-if="!comments.length && !error" class="ce-empty">还没有公开暖评</text>
    <WhisperCommentEditor :editor="editor" />
    <button
      v-if="hasMore && !error"
      class="ce-link"
      :disabled="disabled"
      :loading="isPageActionPending('whisper-comment-more')"
      @click="runPageAction(loadMore, 'whisper-comment-more')"
    >
      加载更多暖评
    </button>
    <AppNotice :message="error" kind="error" floating-only />
    <button
      v-if="error"
      class="ce-link"
      :disabled="disabled"
      :loading="isPageActionPending('whisper-comment-refresh')"
      @click="runPageAction(reload, 'whisper-comment-refresh')"
    >
      {{ hasMore ? '重试加载更多暖评' : '重新读取暖评' }}
    </button>
  </view>
</template>
<style scoped lang="scss">
@use '@/styles/comment-panel.scss';
@use '@/styles/comment-link.scss';
.whisper-comment-panel {
  margin-top: 0;
}
</style>

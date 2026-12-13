<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import CommentThread from '@/components/CommentThread.vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentReplies from '@/components/CommentReplies.vue'
import WhisperCommentEditor from '@/components/WhisperCommentEditor.vue'
import type { useWhisperCommentEditor } from '@/composables/use-whisper-comment-editor'
import { mergeLocated, type CommentWindow } from '@/composables/use-comment-location'
import { callWhisper } from '@/api/whispers'
import type { PublicComment, PublicPost } from '@/types/whispers'
import { session } from '@/utils/session'
const props = defineProps<{
  post: PublicPost
  root: PublicComment
  location?: CommentWindow<PublicComment>
  reportUrl?: string
  canBlock?: boolean
  canWrite: boolean
  blockDisabled?: boolean
  blockLoading?: boolean
  editor?: ReturnType<typeof useWhisperCommentEditor>
}>()
const emit = defineEmits<{
  reply: [rootId: string, replyId: string]
  block: []
  revealed: [id: string]
}>()
const items = ref<PublicComment[]>([])
const cursor = ref<string | null>(null)
const loaded = ref(false)
let olderCursor: string | null = null
const repliesExpanded = ref(false)
const busy = ref(false)
const error = ref('')
let generation = 0
let visible = true
function clear() {
  generation++
  items.value = []
  cursor.value = null
  olderCursor = null
  loaded.value = false
  repliesExpanded.value = false
  busy.value = false
  error.value = ''
}
watch(
  () => [props.root.id, props.post.content_version, props.post.comments_epoch, session.getEpoch()],
  clear,
  { flush: 'sync' },
)
watch(
  () => props.location,
  (selection) => {
    if (!selection?.replies?.length) return
    items.value = mergeLocated(items.value, selection.replies)
    olderCursor = selection.replies_before_cursor || null
    cursor.value = olderCursor || selection.replies_after_cursor || null
    repliesExpanded.value = true
    loaded.value = true
  },
  { immediate: true },
)
onUnmounted(clear)
onUnmounted(() => {
  if (props.editor?.anchor.value.startsWith(props.root.id + ':')) props.editor.setAnchor('')
})
onHide(() => {
  visible = false
  clear()
})
onShow(() => {
  visible = true
})
function canReply(item: PublicComment) {
  return (
    props.canWrite &&
    props.post.comments_open &&
    item.body &&
    !(item.body === '该评论已删除' && item.identity.label === '已删除')
  )
}
function editingReply(id: string) {
  return (
    !!props.editor?.expanded.value &&
    props.editor.rootId.value === props.root.id &&
    props.editor.replyId.value === id
  )
}
function editorHere(id: string) {
  return editingReply(id) && props.editor?.anchor.value === `${props.root.id}:${id}`
}
watch(
  () => [
    props.editor?.expanded.value,
    props.editor?.rootId.value,
    props.editor?.replyId.value,
    props.editor?.anchor.value,
    ...items.value.map((item) => item.id),
  ],
  () => {
    const editor = props.editor
    if (!editor) return
    const target = editor.replyId.value
    if (
      editingReply(target) &&
      (target === props.root.id || items.value.some((item) => item.id === target))
    ) {
      const key = `${props.root.id}:${target}`
      if (editor.anchor.value !== key) editor.setAnchor(key)
    } else if (editor.anchor.value.startsWith(props.root.id + ':')) editor.setAnchor('')
  },
  { immediate: true },
)

watch(
  () => [props.editor?.expanded.value, props.editor?.rootId.value, props.editor?.replyId.value],
  async () => {
    const target = props.editor?.replyId.value
    if (!target || target === props.root.id || !editingReply(target)) return
    repliesExpanded.value = true
    const seen = new Set<string>()
    // 旧回复链接也展开至目标所在分页；请求仍经过原有代次与会话检查。
    while (
      visible &&
      editingReply(target) &&
      !busy.value &&
      !items.value.some((item) => item.id === target)
    ) {
      if (cursor.value && seen.has(cursor.value)) {
        error.value = '回复列表已变化，请重新读取。'
        break
      }
      if (cursor.value) seen.add(cursor.value)
      await load()
      if (error.value || !cursor.value) break
    }
  },
  { immediate: true },
)
async function toggleReplies() {
  repliesExpanded.value = !repliesExpanded.value
  if (!repliesExpanded.value) {
    // 收起楼内列表同时收起其中的输入框；文字与未知请求仍由原控制器保留。
    const editor = props.editor
    if (editor && editor.rootId.value === props.root.id && editor.replyId.value !== props.root.id)
      editor.close()
    return
  }
  if (!loaded.value && !busy.value) await load()
}
async function load() {
  if (!visible || busy.value || (loaded.value && !cursor.value)) return
  const current = generation
  const epoch = session.getEpoch()
  const previous = cursor.value
  error.value = ''
  busy.value = true
  try {
    const result = await callWhisper('whisperCommentsList', {
      path: { post_id: props.post.id },
      query: { root_comment_id: props.root.id, ...(cursor.value ? { cursor: cursor.value } : {}) },
    })
    if (!visible || current !== generation || epoch !== session.getEpoch()) return
    if (
      result.items.some(
        (item) =>
          item.post_id !== props.post.id ||
          item.parent_content_version !== props.post.content_version ||
          item.root_comment_id !== props.root.id,
      ) ||
      (previous && result.next_cursor === previous)
    )
      throw Object.assign(new Error('回复上下文已变化'), { statusCode: 409 })
    items.value = olderCursor
      ? mergeLocated(result.items, items.value)
      : mergeLocated(items.value, result.items)
    if (olderCursor) {
      olderCursor = result.next_cursor
      cursor.value = olderCursor || props.location?.replies_after_cursor || null
    } else cursor.value = result.next_cursor
    loaded.value = true
    error.value = ''
  } catch (failure) {
    if (current === generation) {
      if ([401, 403, 404, 409].includes((failure as { statusCode?: number }).statusCode ?? 0)) {
        items.value = []
        cursor.value = null
        loaded.value = false
      }
      error.value = '楼内回复暂不可读取，请重试。'
    }
  } finally {
    if (current === generation) busy.value = false
  }
}
</script>
<template>
  <view class="whisper-replies">
    <CommentActionBar
      :can-reply="!!canReply(root)"
      :can-expand="!!(root.reply_count || loaded || error)"
      :expanded="repliesExpanded"
      :reply-count="root.reply_count || items.length"
      :report-url="reportUrl"
      :can-block="canBlock"
      :block-disabled="blockDisabled"
      :block-loading="blockLoading"
      @reply="emit('reply', root.id, root.id)"
      @toggle="toggleReplies"
      @block="emit('block')"
    />
    <WhisperCommentEditor v-if="editor && editorHere(root.id)" :editor="editor" />
    <CommentReplies
      :expanded="repliesExpanded"
      :loading="busy"
      :has-more="!!cursor"
      :retry="!!error"
      @more="load"
    >
      <CommentThread
        v-for="item in items"
        :key="item.id"
        nested
        :comment-id="item.id"
        :highlighted="location?.target_id === item.id"
        :label="item.identity.label"
        :body="item.body"
        :content-notice="item.notice_text"
        :author="item.identity.is_author"
        :author-unverified="item.author_unverified"
        :reply-to="item.reply_to_label"
        :time="item.published_at"
        :tags="item.identity.tags"
        @revealed="emit('revealed', $event)"
        ><template #actions>
          <CommentActionBar
            :can-reply="!!canReply(item)"
            :report-url="
              item.allowed_actions.includes('whisperReportCreate')
                ? `/pages/whispers/report?kind=whisper_comment&id=${encodeURIComponent(item.id)}&postId=${encodeURIComponent(post.id)}`
                : undefined
            "
            @reply="emit('reply', root.id, item.id)"
          />
        </template>
        <WhisperCommentEditor v-if="editor && editorHere(item.id)" :editor="editor" />
      </CommentThread>
    </CommentReplies>
    <AppNotice :message="error" kind="error" floating-only />
  </view>
</template>
<style scoped>
.whisper-replies :deep(.inline-comment-editor) {
  margin-left: -84rpx;
}
.whisper-replies :deep(.comment-thread.nested .inline-comment-editor) {
  margin-left: -104rpx;
  margin-right: -20rpx;
}
.whisper-replies {
  margin-top: 4rpx;
}
</style>

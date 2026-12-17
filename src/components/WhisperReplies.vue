<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import CommentThread from '@/components/CommentThread.vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentReplies from '@/components/CommentReplies.vue'

import type { useWhisperCommentEditor } from '@/composables/use-whisper-comment-editor'
import { canExpandReplies, mergePublicComments } from '@/utils/comment-order'
import { mergeLocated, type CommentWindow } from '@/composables/use-comment-location'
import { callWhisper } from '@/api/whispers'
import type { PublicComment, PublicPost } from '@/types/whispers'
import { session } from '@/utils/session'
const props = defineProps<{
  post: PublicPost
  root: PublicComment
  location?: CommentWindow<PublicComment>
  highlighted?: string
  canWrite: boolean
  editor?: ReturnType<typeof useWhisperCommentEditor>
}>()
const emit = defineEmits<{
  reply: [rootId: string, replyId: string, label?: string]
  revealed: [id: string]
}>()
const items = ref<PublicComment[]>([])
const cursor = ref<string | null>(null)
const loaded = ref(false)
// 普通首屏已证明最后一条回复消失时，隐藏上一轮根楼计数，直到收到新的根楼或定位快照。
const emptyFirstPage = ref(false)
const canExpand = computed(
  () => !emptyFirstPage.value && canExpandReplies(props.root.reply_count, items.value),
)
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
  () => [
    props.root,
    props.root.reply_count,
    props.post.content_version,
    props.post.comments_epoch,
    session.getEpoch(),
  ],
  () => {
    emptyFirstPage.value = false
    if (props.root.reply_count === 0) clear()
  },
  { flush: 'sync' },
)
watch(
  () => props.location,
  (selection) => {
    if (!selection || (!selection.authoritative && !selection.replies?.length)) return
    emptyFirstPage.value = false
    // 单楼核对替换旧的读请求，防止撤回最后一条后迟到分页重新填入。
    if (selection.root.reply_count === 0) return clear()
    generation++
    busy.value = false
    error.value = ''
    items.value = mergePublicComments(
      selection.authoritative && !selection.replies_after_cursor ? [] : items.value,
      selection.replies ?? [],
      (i) => i.published_at,
    )
    olderCursor = selection.replies_before_cursor || null
    cursor.value = olderCursor || selection.replies_after_cursor || null
    if (selection.focus !== false && !selection.authoritative) repliesExpanded.value = true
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
    !props.root.tombstone &&
    !item.tombstone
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
      if (!editorHere(target)) editor.setAnchor(key)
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
  const root = props.root
  const count = root.reply_count
  error.value = ''
  busy.value = true
  try {
    const result = await callWhisper('whisperCommentsList', {
      path: { post_id: props.post.id },
      query: { root_comment_id: props.root.id, ...(cursor.value ? { cursor: cursor.value } : {}) },
    })
    if (!visible || current !== generation || epoch !== session.getEpoch()) return
    if (
      (result.parent_content_version !== undefined &&
        result.parent_content_version !== props.post.content_version) ||
      result.items.some(
        (item) =>
          item.post_id !== props.post.id ||
          item.parent_content_version !== props.post.content_version ||
          item.root_comment_id !== props.root.id,
      ) ||
      (previous && result.next_cursor === previous)
    )
      throw Object.assign(new Error('回复上下文已变化'), { statusCode: 409 })
    if (!previous && !result.next_cursor && !result.items.length) {
      clear()
      // 同楼刷新可能带回新回复。旧查询只能清除自身展开态，不能覆盖更新的根楼。
      emptyFirstPage.value = root === props.root && count === props.root.reply_count
      return
    }
    emptyFirstPage.value = false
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
    <view class="expand-replies"
      ><CommentActionBar
        :can-expand="canExpand"
        :expanded="repliesExpanded && canExpand"
        :reply-count="emptyFirstPage ? 0 : root.reply_count"
        @toggle="toggleReplies"
      /> </view
    ><CommentReplies
      :expanded="repliesExpanded && canExpand"
      :loading="busy"
      :has-more="!!cursor"
      :retry="!!error"
      @more="load"
    >
      <CommentThread
        v-for="(item, index) in items"
        :key="item.id"
        :divided="index > 0"
        nested
        :comment-id="item.id"
        :avatar="item.avatar_url"
        :tombstone="item.tombstone"
        :highlighted="highlighted === item.id"
        :label="item.identity?.label"
        :body="item.body"
        :content-notice="item.notice_text"
        :author="item.identity?.is_author"
        :author-unverified="item.author_unverified"
        :reply-to="item.reply_to_label"
        :time="item.published_at"
        :tags="item.identity?.tags"
        :can-reply="!!canReply(item)"
        :report-url="
          item.allowed_actions.includes('whisperReportCreate')
            ? `/pages/whispers/report?kind=whisper_comment&id=${encodeURIComponent(item.id)}&postId=${encodeURIComponent(post.id)}`
            : undefined
        "
        @revealed="emit('revealed', $event)"
        @reply="emit('reply', root.id, item.id, item.identity?.label)"
      />
    </CommentReplies>
    <AppNotice :message="error" kind="error" floating-only />
  </view>
</template>
<style scoped>
.expand-replies {
  margin-left: 92rpx;
}
</style>

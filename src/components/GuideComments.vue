<script setup lang="ts">
import AppNotice from '@/components/AppNotice.vue'
import { computed, ref, watch } from 'vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentComposer from '@/components/CommentComposer.vue'
import CommentReplies from '@/components/CommentReplies.vue'
import CommentThread from '@/components/CommentThread.vue'
import {
  createGuideComment,
  listGuideComments,
  listGuideReplies,
  withdrawGuideComment,
  type GuideComment,
} from '@/api/guides'
import { interactionKey } from '@/api/interactions'
import { mergeLocated, useCommentLocation } from '@/composables/use-comment-location'
import { mergePublicComments } from '@/utils/comment-order'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useUserStore } from '@/stores/user'
import { useCommentRecovery, type GuideCommentCommand } from '@/stores/comment-recovery'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { pendingOperationMessage } from '@/utils/operation-feedback'

const props = defineProps<{ guideId: string; active: boolean; canComment?: boolean }>()
const emit = defineEmits<{ changed: []; loginCompose: [] }>()
type ReplyPage = { items: GuideComment[]; cursor?: string; earlier?: string; later?: string }
const rows = ref<GuideComment[]>([])
const cursor = ref<string>()
const replyPages = ref<Record<string, ReplyPage>>({})
const expanded = ref<Record<string, boolean>>({})
const composer = ref(false)
const target = ref<GuideComment>()
const commentBody = ref('')
const busy = ref(false)
const writing = ref(false)
const error = ref('')
const pending = ref<GuideCommentCommand>()
const recovery = useCommentRecovery()
function forgetPending() {
  delete recovery.guides[props.guideId]
  pending.value = undefined
}
const policy = useContentPublishingPolicyStore()
const user = useUserStore()
const location = useCommentLocation<GuideComment>('guide', () => props.guideId)
const { highlighted } = location
const loggedIn = computed(() => user.isLoggedIn)
const needsVerification = computed(
  () =>
    loggedIn.value &&
    policy.requiresVerification('comment') &&
    user.user?.verification !== 'verified',
)
const canWrite = computed(
  () =>
    loggedIn.value &&
    !needsVerification.value &&
    !user.user?.penalty_notice &&
    props.canComment !== false,
)
let generation = 0
const inScope = () => {
  const run = generation
  const id = props.guideId
  const epoch = session.getEpoch()
  return () =>
    props.active && run === generation && id === props.guideId && epoch === session.getEpoch()
}

async function load(more = false) {
  if (!props.active || !props.guideId || (more && (busy.value || !cursor.value))) return
  const active = inScope()
  busy.value = true
  error.value = ''
  try {
    const result = await listGuideComments(props.guideId, more ? cursor.value : undefined)
    if (!active()) return
    if (more && result.next_cursor === cursor.value) throw new Error('分页位置未更新。')
    rows.value = mergePublicComments(
      more ? rows.value : [],
      result.items,
      (item) => item.created_at,
    )
    cursor.value = result.next_cursor || undefined
    if (!more) {
      replyPages.value = {}
      expanded.value = {}
      await location.locate(active, (window) => {
        rows.value = mergePublicComments(rows.value, [window.root], (item) => item.created_at)
        if (window.replies?.length) {
          expanded.value[window.root_id] = true
          replyPages.value[window.root_id] = {
            items: window.replies,
            earlier: window.replies_before_cursor || undefined,
            later: window.replies_after_cursor || undefined,
          }
        }
      })
    }
  } catch (failure) {
    if (!active()) return
    if (failure instanceof RequestError && [401, 403, 404].includes(failure.statusCode)) {
      rows.value = []
      replyPages.value = {}
      location.clear()
    }
    error.value = '评论暂时无法读取，请重试。'
  } finally {
    if (active()) busy.value = false
  }
}

async function loadReplies(root: string) {
  if (busy.value || !props.active) return
  const active = inScope()
  const previous = replyPages.value[root]
  const next = previous?.earlier || previous?.cursor || previous?.later
  if (previous && !next) return
  busy.value = true
  error.value = ''
  try {
    const result = await listGuideReplies(props.guideId, root, next)
    if (!active()) return
    if (next && result.next_cursor === next) throw new Error('分页位置未更新。')
    replyPages.value[root] = {
      items: previous?.earlier
        ? mergeLocated(result.items, previous.items)
        : mergeLocated(previous?.items ?? [], result.items),
      earlier: previous?.earlier ? result.next_cursor || undefined : undefined,
      later: previous?.earlier ? previous.later : undefined,
      cursor: previous?.earlier ? undefined : result.next_cursor || undefined,
    }
  } catch {
    if (active()) error.value = '楼内回复暂时无法读取，请重试。'
  } finally {
    if (active()) busy.value = false
  }
}

function toggleReplies(root: string) {
  expanded.value[root] = !expanded.value[root]
  if (expanded.value[root] && !replyPages.value[root]) void loadReplies(root)
}

function compose(reply?: GuideComment) {
  if (!canWrite.value || pending.value || writing.value) return
  target.value = reply
  composer.value = true
}

function openComposer() {
  if (!loggedIn.value) emit('loginCompose')
  else compose()
}

function close() {
  if (pending.value) return
  composer.value = false
  target.value = undefined
  commentBody.value = ''
}

async function execute() {
  const command = pending.value
  if (!command || writing.value || !props.active) return
  const active = inScope()
  recovery.guides[props.guideId] = command
  writing.value = true
  error.value = ''
  try {
    if ('removal' in command) {
      await withdrawGuideComment(props.guideId, command.removal, command.key)
      if (!active()) return
      uni.$emit('app:notice', { message: '评论已撤回。', kind: 'success' })
    } else {
      const result = await createGuideComment(props.guideId, command.data, command.key)
      if (!active()) return
      if (!result?.id) throw new RequestError('评论回执不完整。', -2)
      location.remember(result.id)
      uni.hideKeyboard()
      uni.$emit('app:notice', { message: '评论已受理，审核通过后公开。', kind: 'success' })
    }
    forgetPending()
    close()
    await load()
    emit('changed')
  } catch (failure) {
    if (!active()) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
      forgetPending()
      error.value =
        failure instanceof RequestError && failure.error_code === 'VERIFICATION_REQUIRED'
          ? '完成学生认证后可评论。'
          : '评论无法提交，请核对内容或刷新后再试。'
    } else
      command.feedback = pendingOperationMessage(
        failure,
        'removal' in command ? '撤回评论' : '发送评论',
        '核实本次评论操作',
      )
  } finally {
    if (active()) writing.value = false
  }
}

async function submit() {
  if (!canWrite.value && !pending.value) return
  if (!pending.value) {
    const text = commentBody.value.trim()
    if (!text || Array.from(text).length > 500) {
      error.value = '请填写 1 至 500 字的评论。'
      uni.$emit('app:notice', { message: error.value, kind: 'error' })
      return
    }
    pending.value = {
      key: interactionKey(),
      data: { body: text, ...(target.value ? { reply_to_comment_id: target.value.id } : {}) },
    }
  }
  await execute()
}

async function withdraw(comment: GuideComment) {
  if (!comment.can_withdraw || pending.value || writing.value) return
  const active = inScope()
  const confirm = await uni.showModal({
    title: '撤回这条评论？',
    content: '已经公开的回复仍可查看。',
    confirmText: '撤回',
  })
  if (!active() || !confirm.confirm || pending.value || writing.value) return
  pending.value = { key: interactionKey(), removal: comment.id }
  await execute()
}

watch(
  [() => props.active, () => props.guideId, () => session.getEpoch()],
  ([isActive, id, epoch], [, oldId, oldEpoch]) => {
    generation++
    busy.value = false
    writing.value = false
    rows.value = []
    replyPages.value = {}
    expanded.value = {}
    cursor.value = undefined
    if (id !== oldId || epoch !== oldEpoch) {
      pending.value = undefined
      close()
    }
    if (isActive) {
      pending.value = recovery.guides[id]
      void load()
    }
  },
  { immediate: true },
)
defineExpose({ load, compose })
</script>

<template>
  <view class="guide-comments ui-section">
    <view class="comment-top">
      <text class="ui-section-title">评论</text>
      <button
        v-if="(!loggedIn || canWrite) && !composer && !pending"
        class="ui-button"
        @click="openComposer"
      >
        {{ loggedIn ? '写评论' : '登录后评论' }}
      </button>
      <navigator v-else-if="needsVerification" class="ui-link" url="/pages/verification/index"
        >认证后写评论</navigator
      >
    </view>
    <CommentComposer
      v-if="composer"
      v-model="commentBody"
      :title="target ? '回复 ' + target.author.label : '写评论'"
      expanded
      focus
      :disabled="writing || !!pending"
      :submit-disabled="writing"
      :submit-label="pending ? '核实本次发送' : '发送'"
      @submit="runPageAction(submit, 'guide-comment-submit')"
      @close="close"
    />
    <button
      v-if="pending && !composer"
      class="ui-button"
      :disabled="writing"
      :loading="isPageActionPending('guide-comment-retry')"
      @click="runPageAction(execute, 'guide-comment-retry')"
    >
      核实本次评论操作
    </button>
    <AppNotice :message="pending?.feedback" kind="uncertain" />
    <CommentThread
      v-for="root in rows"
      :key="root.id"
      :comment-id="root.id"
      :label="root.author?.label || '同学'"
      :body="root.body"
      :highlighted="highlighted === root.id"
      :author-unverified="root.author_unverified"
      :time="root.created_at"
      @revealed="location.revealed"
    >
      <template #actions>
        <CommentActionBar
          :can-reply="canWrite && !!root.body"
          :can-expand="!!root.reply_count || !!replyPages[root.id]"
          :expanded="!!expanded[root.id]"
          :reply-count="root.reply_count"
          @reply="compose(root)"
          @toggle="toggleReplies(root.id)"
        />
        <button
          v-if="root.can_withdraw"
          class="ui-button"
          :loading="isPageActionPending('guide-withdraw-root-' + root.id)"
          @click="runPageAction(() => withdraw(root), 'guide-withdraw-root-' + root.id)"
        >
          撤回
        </button>
      </template>
      <CommentReplies
        :expanded="!!expanded[root.id]"
        :loading="busy"
        :has-more="
          !!(
            replyPages[root.id]?.cursor ||
            replyPages[root.id]?.earlier ||
            replyPages[root.id]?.later
          )
        "
        @more="loadReplies(root.id)"
      >
        <CommentThread
          v-for="reply in replyPages[root.id]?.items || []"
          :key="reply.id"
          :comment-id="reply.id"
          :label="reply.author?.label || '同学'"
          :body="reply.body"
          :highlighted="highlighted === reply.id"
          :author-unverified="reply.author_unverified"
          :reply-to="reply.reply_to_label"
          :time="reply.created_at"
          nested
          @revealed="location.revealed"
        >
          <template #actions>
            <CommentActionBar :can-reply="canWrite && !!reply.body" @reply="compose(reply)" />
            <button
              v-if="reply.can_withdraw"
              class="ui-button"
              :loading="isPageActionPending('guide-withdraw-reply-' + root.id + '-' + reply.id)"
              @click="
                runPageAction(
                  () => withdraw(reply),
                  'guide-withdraw-reply-' + root.id + '-' + reply.id,
                )
              "
            >
              撤回
            </button>
          </template>
        </CommentThread>
      </CommentReplies>
    </CommentThread>
    <text v-if="!busy && !rows.length && !error" class="ui-meta">还没有公开评论。</text>
    <AppNotice :message="error" kind="error" />
    <button
      v-if="cursor || error"
      class="ui-button"
      :disabled="busy"
      :loading="isPageActionPending('guide-comments-more')"
      @click="runPageAction(() => load(!!cursor), 'guide-comments-more')"
    >
      {{ cursor ? '加载更多评论' : '重读评论' }}
    </button>
  </view>
</template>
<style scoped>
.guide-comments {
  margin-top: 20rpx;
}
.comment-top {
  display: flex;
  gap: 12rpx;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.guide-comments button.ui-button {
  width: auto;
  margin: 0;
  min-height: 32px;
}
</style>

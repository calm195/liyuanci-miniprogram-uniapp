<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { useCommentIdentity } from '@/stores/comment-identity'
import AppNotice from '@/components/AppNotice.vue'
import { computed, ref, watch, onUnmounted } from 'vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentComposer from '@/components/CommentComposer.vue'
import ProfileAvatar from '@/components/ProfileAvatar.vue'
import CommentReplies from '@/components/CommentReplies.vue'
import CommentFeedback from './CommentFeedback.vue'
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
import { canExpandReplies, mergePublicComments } from '@/utils/comment-order'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useUserStore } from '@/stores/user'
import { useCommentRecovery, type GuideCommentCommand } from '@/stores/comment-recovery'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { pendingOperationMessage } from '@/utils/operation-feedback'

const props = defineProps<{
  guideId: string
  commentCount?: number
  active: boolean
  canComment?: boolean
}>()
const emit = defineEmits<{ changed: []; loginCompose: [] }>()
type ReplyPage = { items: GuideComment[]; cursor?: string; earlier?: string; later?: string }
const rows = ref<GuideComment[]>([])
const cursor = ref<string>()
const replyPages = ref<Record<string, ReplyPage>>({})
const expanded = ref<Record<string, boolean>>({})
const failedPage = ref<'first' | 'more'>()
const failedRoot = ref('')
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
const identities = useCommentIdentity()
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
    failedPage.value = undefined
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
      failedRoot.value = ''
      await location.locate(
        active,
        (window, focus) => {
          rows.value = mergePublicComments(rows.value, [window.root], (item) => item.created_at)
          if (window.root.reply_count === 0) {
            delete expanded.value[window.root_id]
            delete replyPages.value[window.root_id]
            if (failedRoot.value === window.root_id) failedRoot.value = ''
            return
          }
          if (window.authoritative || window.replies?.length) {
            if (focus) expanded.value[window.root_id] = true
            replyPages.value[window.root_id] = {
              items: mergePublicComments(
                window.authoritative && !window.replies_after_cursor
                  ? []
                  : (replyPages.value[window.root_id]?.items ?? []),
                window.replies ?? [],
                (i) => i.created_at,
              ),
              earlier: window.replies_before_cursor || undefined,
              later: window.replies_after_cursor || undefined,
            }
          }
        },
        (id, visible) => {
          if (!visible) {
            rows.value = rows.value.filter((i) => i.id !== id)
            delete replyPages.value[id]
            for (const page of Object.values(replyPages.value))
              page.items = page.items.filter((i) => i.id !== id)
          }
          emit('changed')
        },
        () => composer.value,
      )
    }
  } catch (failure) {
    if (!active()) return
    if (failure instanceof RequestError && [401, 403, 404].includes(failure.statusCode)) {
      rows.value = []
      replyPages.value = {}
      location.clear()
    } else failedPage.value = more ? 'more' : 'first'
    error.value = '评论暂时无法读取。'
  } finally {
    if (active()) busy.value = false
  }
}

async function loadReplies(root: string) {
  if (busy.value || !props.active) return
  const active = inScope()
  const previous = replyPages.value[root]
  const oldRoot = rows.value.find((r) => r.id === root)
  const current = () =>
    active() &&
    replyPages.value[root] === previous &&
    rows.value.find((r) => r.id === root) === oldRoot
  const next = previous?.earlier || previous?.cursor || previous?.later
  if (previous && !next) return
  busy.value = true
  error.value = ''
  try {
    const result = await listGuideReplies(props.guideId, root, next)
    if (!current()) return
    if (failedRoot.value === root) failedRoot.value = ''
    if (next && result.next_cursor === next) throw new Error('分页位置未更新。')
    if (!Array.isArray(result.items)) throw new Error('楼内回复格式异常')
    if (!previous && !result.items.length && result.next_cursor == null) {
      if (oldRoot) oldRoot.reply_count = 0
      delete expanded.value[root]
      delete replyPages.value[root]
      return
    }
    replyPages.value[root] = {
      items: previous?.earlier
        ? mergeLocated(result.items, previous.items)
        : mergeLocated(previous?.items ?? [], result.items),
      earlier: previous?.earlier ? result.next_cursor || undefined : undefined,
      later: previous?.earlier ? previous.later : undefined,
      cursor: previous?.earlier ? undefined : result.next_cursor || undefined,
    }
  } catch (cause) {
    if (!current()) return
    if (cause instanceof RequestError && [401, 403, 404, 409].includes(cause.statusCode))
      delete replyPages.value[root]
    failedRoot.value = root
    error.value = '楼内回复暂时无法读取。'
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
  if (identities.upgrade('guide')) {
    error.value = '请更新小程序后再发言'
    return
  }
  target.value = reply
  composer.value = true
}

function openComposer() {
  if (!loggedIn.value) emit('loginCompose')
  else if (commentBody.value || target.value) composer.value = true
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
      const result = await createGuideComment(
        props.guideId,
        command.data,
        command.key,
        !!command.feedback && !!command.reconcile,
        command.reconcile === false,
      )
      if (!active()) return
      if (command.feedback && command.reconcile && result?.command_outcome === 'not_accepted') {
        forgetPending()
        target.value = undefined
        commentBody.value = command.data.body
        composer.value = true
        error.value = '未受理，已保留正文，请核对回复对象。'
        return
      }
      if (!result?.id) throw new RequestError('评论回执不完整。', -2)
      location.remember(result.id)
      uni.hideKeyboard()
      uni.$emit('app:notice', { message: '评论已发送', kind: 'success' })
    }
    forgetPending()
    close()
    if ('removal' in command) {
      location.stop()
      location.dismiss(command.removal)
      await load()
      emit('changed')
    }
  } catch (failure) {
    if (!active()) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if (
      !(command.reconcile && command.feedback) &&
      status >= 400 &&
      status < 500 &&
      ![408, 429].includes(status)
    ) {
      forgetPending()
      error.value =
        failure instanceof RequestError && failure.error_code === 'VERIFICATION_REQUIRED'
          ? '完成学生认证后可评论。'
          : '评论无法提交，请核对内容后再试。'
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
    if (writing.value) return
    const current = inScope()
    writing.value = true
    try {
      await identities.ready('guide')
    } catch (e) {
      if (current()) error.value = e instanceof Error ? e.message : '请重新核对评论能力'
      return
    } finally {
      if (current()) writing.value = false
    }
    if (!current() || !canWrite.value) return
    pending.value = {
      key: interactionKey(),
      reconcile: !!identities.caps?.guide.write && !!identities.caps?.guide.reconcile,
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
    location.stop()
    busy.value = false
    writing.value = false
    rows.value = []
    replyPages.value = {}
    expanded.value = {}
    failedPage.value = undefined
    failedRoot.value = ''
    cursor.value = undefined
    if (id !== oldId || epoch !== oldEpoch) {
      pending.value = undefined
      close()
    }
    if (isActive) {
      pending.value = recovery.guides[id]
      if (pending.value && 'data' in pending.value) commentBody.value = pending.value.data.body
      void identities.refresh()
      void load()
    }
  },
  { immediate: true },
)
onUnmounted(location.stop)
defineExpose({ load, compose })
</script>

<template>
  <view class="guide-comments comment-panel" @touchmove="location.interrupt"
    ><CommentFeedback
      :items="location.feedback.value"
      @jump="location.jump"
      @dismiss="location.dismiss"
    />
    <view class="ce-heading">
      <view class="ce-title" role="heading"
        ><text>评论</text
        ><text v-if="commentCount != null" class="ce-count">{{ commentCount }}</text></view
      >
      <button
        v-if="(!loggedIn || canWrite) && !composer && !pending"
        class="ce-link ce-write"
        @click="openComposer"
      >
        {{ loggedIn ? (commentBody || target ? '继续编辑' : '写评论') : '登录后评论' }}
      </button>
      <navigator v-else-if="needsVerification" class="ce-link" url="/pages/verification/index"
        >认证后写评论</navigator
      >
    </view>
    <CommentComposer
      v-if="composer"
      v-model="commentBody"
      :title="target ? '回复 ' + target.author.label : '写一条评论'"
      expanded
      focus
      :disabled="writing || !!pending"
      :submit-disabled="writing"
      :submit-label="pending ? '核实本次发送' : target ? '发送回复' : '发送评论'"
      :can-cancel="!!(target || commentBody) && !pending"
      @submit="runPageAction(submit, 'guide-comment-submit')"
      @cancel="close"
      @close="composer = false"
    >
      <template #identity>
        <view v-if="user.user" class="guide-identity">
          <text class="guide-caption">本条评论身份</text>
          <ProfileAvatar :key="user.user.avatar_url" :src="user.user.avatar_url" :size="54" />
          <text class="guide-name">{{ user.user.nickname || '同学' }}</text>
          <image
            src="/static/icons/lock.svg"
            mode="aspectFit"
            class="lock"
            aria-label="沿用个人资料昵称"
          />
        </view>
      </template>
    </CommentComposer>
    <button
      v-if="pending && !composer"
      class="ce-link"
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
      :avatar="root.avatar_url"
      :tombstone="root.tombstone"
      :label="root.author?.label || '同学'"
      :body="root.body"
      :highlighted="highlighted === root.id"
      :author-unverified="root.author_unverified"
      :time="root.created_at"
      :can-reply="canWrite && !root.tombstone && !!root.body"
      @reply="compose(root)"
      @revealed="location.revealed"
    >
      <template #actions>
        <CommentActionBar
          :can-expand="canExpandReplies(root.reply_count, replyPages[root.id]?.items)"
          :expanded="
            !!expanded[root.id] && canExpandReplies(root.reply_count, replyPages[root.id]?.items)
          "
          :reply-count="root.reply_count"
          @toggle="toggleReplies(root.id)"
        />
        <button
          v-if="root.can_withdraw"
          class="ce-link"
          :loading="isPageActionPending('guide-withdraw-root-' + root.id)"
          @click="runPageAction(() => withdraw(root), 'guide-withdraw-root-' + root.id)"
        >
          撤回
        </button>
      </template>
      <CommentReplies
        :expanded="
          !!expanded[root.id] && canExpandReplies(root.reply_count, replyPages[root.id]?.items)
        "
        :loading="busy"
        :has-more="
          !!(
            replyPages[root.id]?.cursor ||
            replyPages[root.id]?.earlier ||
            replyPages[root.id]?.later
          )
        "
        :retry="failedRoot === root.id"
        @more="loadReplies(root.id)"
      >
        <CommentThread
          v-for="(reply, index) in replyPages[root.id]?.items || []"
          :key="reply.id"
          :comment-id="reply.id"
          :avatar="reply.avatar_url"
          :tombstone="reply.tombstone"
          :label="reply.author?.label || '同学'"
          :body="reply.body"
          :highlighted="highlighted === reply.id"
          :author-unverified="reply.author_unverified"
          :reply-to="reply.reply_to_label"
          :time="reply.created_at"
          :divided="index > 0"
          :can-reply="canWrite && !root.tombstone && !!reply.body"
          nested
          @reply="compose(reply)"
          @revealed="location.revealed"
        >
          <template #actions>
            <button
              v-if="reply.can_withdraw"
              class="ce-link"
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
    <text v-if="!busy && !rows.length && !error" class="ce-empty">还没有公开评论</text>
    <AppNotice :message="error" kind="error" />
    <AutomaticRead
      :enabled="active && !!failedPage"
      :busy="busy || writing || composer || !!pending"
      @read="load(failedPage === 'more')"
    />
    <button
      v-if="cursor && !failedPage"
      class="ce-link"
      :disabled="busy"
      :loading="isPageActionPending('guide-comments-more')"
      @click="runPageAction(() => load(!!cursor), 'guide-comments-more')"
    >
      加载更多评论
    </button>
  </view>
</template>
<style scoped lang="scss">
@use '@/styles/comment-panel.scss';
@use '@/styles/comment-link.scss';
.guide-identity {
  display: flex;
  align-items: center;
  gap: 12rpx;
  min-width: 0;
  min-height: 76rpx;
}
.guide-identity .guide-caption {
  flex: none;
  margin: 0 auto 0 0;
  font-size: 26rpx;
  color: var(--theme-muted);
}
.guide-identity .guide-name {
  margin: 0;
  min-width: 0;
  max-width: 12em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 28rpx;
  font-weight: 600;
  color: var(--theme-ink);
}
.guide-identity .lock {
  width: 28rpx;
  height: 28rpx;
  flex: none;
}
</style>

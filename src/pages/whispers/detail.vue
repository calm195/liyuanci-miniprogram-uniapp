<script setup lang="ts">
import { useLogin, useLoginRefresh } from '@/composables/use-login'
import CommentFeedback from '@/components/CommentFeedback.vue'
import { useWhisperCommentEditor } from '@/composables/use-whisper-comment-editor'
import { useCommentLocation, type CommentWindow } from '@/composables/use-comment-location'
import { mergePublicComments } from '@/utils/comment-order'
import WhisperCommentPanel from '@/components/WhisperCommentPanel.vue'
import WhisperHugButton from '@/components/WhisperHugButton.vue'
import AppPage from '@/components/AppPage.vue'
import SharedContentNavigation from '@/components/SharedContentNavigation.vue'
import PageHeading from '@/components/PageHeading.vue'
import AppIcon from '@/components/AppIcon.vue'
import WhisperContent from '@/components/WhisperContent.vue'
import WishImages from '@/components/WishImages.vue'
import FavoriteButton from '@/components/FavoriteButton.vue'
import { useContentView } from '@/composables/use-content-view'
import WhisperPostEditor from '@/components/WhisperPostEditor.vue'
import { useWhisperPostEditor } from '@/composables/use-whisper-post-editor'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onShareAppMessage } from '@dcloudio/uni-app'
import { useWhisperShare } from '@/composables/use-whisper-share'
import { openWishActionGate, type WishActionReady } from '@/composables/use-wish-action-return'
import { useUserStore } from '@/stores/user'
import {
  isShareBrowseOnly,
  prepareSharedContentBackStack,
  sharedContentPath,
} from '@/utils/shared-content-navigation'
import { shareReference } from '@/utils/share'
import { session } from '@/utils/session'
import { callWhisper } from '@/api/whispers'
import { useWhispersStore } from '@/stores/whispers'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useWhisperPage } from '@/composables/use-whisper-page'
import { useWhisperHug } from '@/composables/use-whisper-hug'
import { mergeWhisperPage, whisperStates } from '@/utils/whisper-content'
import { canWhisperAction, whisperKey } from '@/utils/whispers'
import type { OwnerPost, PublicPost, PublicComment } from '@/types/whispers'
const { requestLogin } = useLogin()
const user = useUserStore()
let openingVerification = false
let pendingComment: { id?: string; rootId?: string; replyId?: string } | null = null
const module = useWhispersStore()
const publishingPolicy = useContentPublishingPolicyStore()
const recordView = useContentView('whisper_post')
const id = ref('')
const editing = ref(false)
const manage = ref(false)
const browseOnly = ref(false)
const sharedEntry = ref(false)
const editor = useWhisperPostEditor(() => openingVerification)
const ownerPost = ref<OwnerPost | null>(null)
const post = ref<PublicPost | null>(null)
const commentLocation = useCommentLocation<PublicComment>(
  'whisper',
  () => id.value,
  () => post.value?.content_version,
)
const located = ref<CommentWindow<PublicComment>>()
const commentEditor = useWhisperCommentEditor(
  () => openingVerification,
  async (result) => {
    if (result.content_version > 1) {
      commentLocation.stop()
      commentLocation.dismiss(result.id)
    }
    if (
      result.accepted_content_version === result.content_version &&
      result.accepted_content_version
    )
      commentLocation.remember(result.id, result.accepted_content_version)
    if (result.content_version > 1 || !post.value) await load()
    else resumeLocations()
  },
  true,
)
const comments = ref<PublicComment[]>([])
const cursor = ref<string | null>(null)
const commentsError = ref('')
const seen = new Set<string>()
const hugCelebrating = ref(false)
const hugSparks = [
  { x: -100, y: -138, angle: -34, size: 42 },
  { x: 8, y: -172, angle: 6, size: 52 },
  { x: 116, y: -119, angle: 31, size: 36 },
  { x: 154, y: -14, angle: 50, size: 44 },
  { x: 88, y: 85, angle: 24, size: 32 },
  { x: -65, y: 106, angle: -24, size: 34 },
  { x: -151, y: -22, angle: -52, size: 44 },
]
let hugTimer: ReturnType<typeof globalThis.setTimeout> | undefined
function stopHugCelebration() {
  if (hugTimer !== undefined) globalThis.clearTimeout(hugTimer)
  hugTimer = undefined
  hugCelebrating.value = false
}
function clear() {
  stopHugCelebration()
  editing.value = false
  ownerPost.value = null
  clearPublic()
}
function clearPublic() {
  post.value = null
  comments.value = []
  located.value = undefined
  cursor.value = null
  commentsError.value = ''
  seen.clear()
}
function revokeComments() {
  commentEditor.discard(id.value)
  commentLocation.clear()
}
const page = useWhisperPage(
  clear,
  () => {
    if (!manage.value) void load()
  },
  {
    choosingImage: () => editing.value && editor.imagesPicking.value,
    openingVerification: () => openingVerification,
  },
)
const { busy, writing, error, notice, retryReady, readStatus } = page
watch(readStatus, (status) => {
  if ([401, 403, 404, 410].includes(status)) revokeComments()
})
const actionsLocked = computed(() => busy.value || writing.value || retryReady.value)
const share = useWhisperShare(() =>
  browseOnly.value || editing.value || manage.value || actionsLocked.value ? null : post.value,
)
onShareAppMessage(share.friendShare)
let shareReturn: { id: string; ready?: WishActionReady } | null = null
const pendingShare = ref<{ id: string; owner: string; epoch: number } | null>(null)
watch([post, actionsLocked, pendingShare], () => {
  const intent = pendingShare.value
  if (!intent || actionsLocked.value || post.value?.id !== intent.id) return
  pendingShare.value = null
  if (intent.owner === user.user?.id && intent.epoch === session.getEpoch()) void requestShare()
})

async function requestShare() {
  const target = post.value
  if (!target || browseOnly.value || editing.value || manage.value || actionsLocked.value) return
  if (share.open.value) {
    share.close()
    return
  }
  if (!user.validated || !user.user?.id || !session.getToken()) {
    requestLogin(async () => {
      const account = user.user?.id
      if (!account) return
      pendingShare.value = { id: target.id, owner: account, epoch: session.getEpoch() }
      if (!post.value) await load()
    })
    return
  }
  if (user.user.verification !== 'verified') {
    const owner = user.user.id
    const epoch = session.getEpoch()
    const intent: NonNullable<typeof shareReturn> = { id: target.id }
    shareReturn = intent
    try {
      await openWishActionGate(
        'verification',
        (ready) => {
          if (shareReturn === intent && ready?.owner === owner && ready.epoch === epoch)
            intent.ready = ready
        },
        'whisper',
      )
    } catch {
      if (shareReturn === intent) shareReturn = null
      error.value = '无法打开学生认证，请重试。'
    }
    return
  }
  await share.prepare()
}
const unavailable = computed(() => readStatus.value === 403 || readStatus.value === 404)
const canBlock = computed(() =>
  canWhisperAction('Workspace', module.workspace, 'interactionBlockCreate'),
)
const canReportPost = computed(
  () =>
    !!post.value &&
    !post.value.viewer_is_author &&
    canWhisperAction('PublicPost', post.value, 'whisperReportCreate'),
)
const canBlockPost = computed(() => !!post.value && !post.value.viewer_is_author && canBlock.value)
const canWriteComment = computed(
  () =>
    !!post.value?.comments_open &&
    (canWhisperAction('PublicPost', post.value, 'whisperCommentCreate') || !session.getToken()) &&
    !commentNeedsVerification.value,
)
const commentNeedsVerification = computed(
  () =>
    !!post.value?.comments_open &&
    !module.workspace?.write_restricted &&
    commentEditor.needsVerification.value,
)
async function openPublishingVerification() {
  if (
    openingVerification ||
    actionsLocked.value ||
    editor.busy.value ||
    editor.writing.value ||
    commentEditor.busy.value ||
    commentEditor.writing.value
  )
    return
  openingVerification = true
  try {
    await openWishActionGate('verification', () => {}, 'whisper')
  } catch {
    openingVerification = false
    error.value = '无法打开学生认证，请重试。'
  }
}
async function edit() {
  if ((!ownerPost.value && !post.value?.viewer_is_author) || editor.locked.value) return
  editor.id.value = id.value
  await editor.load()
  if (editor.record.value) {
    manage.value = true
    editing.value = true
    ownerPost.value = null
    clearPublic()
    error.value = ''
  } else error.value = editor.error.value
}
async function cancelEdit() {
  if (!editing.value || editor.locked.value) return
  editor.page.reset()
  editing.value = false
  await load()
}
async function load(more = false) {
  if (more && (!post.value || !cursor.value)) return
  const previous = more ? cursor.value! : undefined
  const context = post.value
  await page.read(async (active) => {
    if (browseOnly.value) {
      const result = await callWhisper(
        'whisperPostGet',
        { path: { post_id: id.value } },
        { anonymous: true },
      )
      if (!active()) return
      if (result.id !== id.value) throw new Error('帖子目标不匹配，请重新打开。')
      post.value = result
      return
    }
    if (!more) await Promise.all([publishingPolicy.refresh(), module.refresh()])
    if (!active()) return
    if (!module.config?.enabled) throw new Error('悄悄话尚未开放或当前不可用。')
    if (manage.value && !more) {
      if (!session.getToken()) throw new Error('请登录后查看自己的悄悄话。')
      const result = await callWhisper('whisperOwnPostGet', { path: { post_id: id.value } })
      if (!active()) return
      if (result.id !== id.value) throw new Error('帖子目标不匹配，请重新打开。')
      ownerPost.value = result
      if (result.status !== 'published' || result.hidden) {
        revokeComments()
        clearPublic()
        return
      }
    }
    const result = await callWhisper('whisperPostGet', { path: { post_id: id.value } })
    if (!active()) return
    if (result.id !== id.value) throw new Error('帖子目标不匹配，请重新打开。')
    if (
      more &&
      context &&
      (context.version !== result.version ||
        context.comments_epoch !== result.comments_epoch ||
        context.content_version !== result.content_version)
    )
      throw new Error('原帖上下文已变化，请刷新重新读取评论。')
    post.value = result
    if (!more && !browseOnly.value) {
      commentEditor.restoreForPost(result)
      await commentEditor.resumeNickname?.()
      if (!active()) return
    }
    if (!more && !manage.value) void recordView(result.id)
    commentsError.value = ''
    try {
      const list = await callWhisper('whisperCommentsList', {
        path: { post_id: id.value },
        query: { limit: 20, ...(previous ? { cursor: previous } : {}) },
      })
      if (!active()) return
      if (
        (list.parent_content_version !== undefined &&
          list.parent_content_version !== result.content_version) ||
        list.items.some(
          (item) =>
            item.post_id !== result.id || item.parent_content_version !== result.content_version,
        )
      )
        throw Object.assign(new Error('评论与原帖正文版本不匹配，请刷新。'), { statusCode: 409 })
      if (!more) seen.clear()
      const merged = mergeWhisperPage(more ? comments.value : [], list, previous, seen)
      comments.value = mergePublicComments([], merged.items, (item) => item.published_at)
      cursor.value = merged.cursor
      commentsError.value = ''
      if (!more) {
        located.value = undefined
        resumeLocations()
      }
    } catch (failure) {
      if (!active()) return
      // 父帖失效或上下文冲突不能保留旧正文；其他评论错误只影响评论区。
      if (
        failure &&
        typeof failure === 'object' &&
        'statusCode' in failure &&
        [401, 403, 404, 409].includes(Number(failure.statusCode))
      )
        throw failure
      if (!more) {
        comments.value = []
        cursor.value = null
      }
      commentsError.value = '评论暂不可读取，请刷新后重试。'
    }
  }, more)
}
let counts = 0
function resumeLocations() {
  const parent = post.value
  if (!parent) return
  const current = () => post.value === parent
  void commentLocation.locate(
    current,
    (window, focus) => {
      comments.value = mergePublicComments(comments.value, [window.root], (i) => i.published_at)
      if (focus || window.authoritative || window.replies?.length)
        located.value = { ...window, focus }
    },
    (id, visible) => {
      if (!visible) comments.value = comments.value.filter((i) => i.id !== id)
      const turn = ++counts
      void callWhisper('whisperPostGet', { path: { post_id: parent.id } })
        .then((fresh) => {
          if (current() && turn === counts && fresh.content_version === parent.content_version)
            parent.comment_count = fresh.comment_count
        })
        .catch(() => {})
    },
    () => commentEditor.expanded.value,
  )
}
async function openComment(rootId = '', replyId = '', commentId = '', replyLabel = '') {
  const target = post.value?.id
  if (!target || editing.value) return
  if (!session.getToken()) {
    requestLogin(async () => {
      await load()
      if (post.value?.id === target) await openComment(rootId, replyId, commentId)
    })
    return
  }
  if (commentId || canWriteComment.value)
    await commentEditor.open({ postId: target, rootId, replyId, id: commentId, replyLabel })
}
const hug = useWhisperHug(
  page,
  (targetId) => (post.value?.id === targetId ? post.value : null),
  (updated, wasActive) => {
    post.value = updated
    stopHugCelebration()
    if (!wasActive && updated.my_hug?.active) {
      hugCelebrating.value = true
      hugTimer = globalThis.setTimeout(stopHugCelebration, 1000)
    }
  },
  () => load(),
)
async function block(comment?: PublicComment) {
  if (comment && !comments.value.includes(comment)) return
  const target = comment ?? post.value
  if (
    !target ||
    target.viewer_is_author ||
    !canWhisperAction('Workspace', module.workspace, 'interactionBlockCreate')
  )
    return
  await page.write(
    'interactionBlockCreate',
    {
      data: {
        source: {
          kind: comment ? 'whisper_comment' : 'whisper_post',
          id: target.id,
          content_version: target.content_version,
        },
      },
      key: whisperKey(),
    },
    () => {
      clear()
      notice.value = '屏蔽请求已受理，可在个人设置管理屏蔽记录。'
    },
    () => load(),
  )
}
function scrollToComments() {
  void uni.pageScrollTo({ selector: '#whisper-comments', duration: 200 })
}
onLoad((query) => {
  id.value =
    query?.scene !== undefined
      ? (shareReference(query) ?? '')
      : typeof query?.id === 'string'
        ? query.id
        : ''
  browseOnly.value = isShareBrowseOnly()
  sharedEntry.value = query?.scene !== undefined || query?.shared === '1'
  manage.value = !sharedEntry.value && !browseOnly.value && query?.manage === '1'
  if (!sharedEntry.value && !browseOnly.value && query?.compose === '1')
    pendingComment = {
      id: typeof query.commentId === 'string' ? query.commentId : '',
      rootId: typeof query.rootId === 'string' ? query.rootId : '',
      replyId: typeof query.replyId === 'string' ? query.replyId : '',
    }
})
page.onRefresh(() => (editing.value ? editor.load(true) : load()))
onShow(async () => {
  if (page.returnedFromImagePicker()) return
  const returningToDraft = openingVerification
  openingVerification = false
  if (returningToDraft && editing.value) {
    void editor.load(true)
    return
  }
  browseOnly.value = isShareBrowseOnly()
  if (
    sharedEntry.value &&
    (await prepareSharedContentBackStack(sharedContentPath('whisper', id.value)))
  )
    return
  const returned = shareReturn
  shareReturn = null
  if (returned?.ready) pendingShare.value = { id: returned.id, ...returned.ready }
  void load().then(async () => {
    if (returningToDraft && commentEditor.expanded.value) await commentEditor.load(true)
    const pending = pendingComment
    pendingComment = null
    if (pending && post.value) await openComment(pending.rootId, pending.replyId, pending.id)
  })
})
useLoginRefresh(() => (editing.value ? editor.load(true) : load()))
</script>
<template>
  <AppPage responsive-padding :hide-entry-prompts="browseOnly">
    <SharedContentNavigation v-if="sharedEntry && !browseOnly && !editing" kind="whisper" />
    <canvas v-if="!browseOnly" :canvas-id="share.canvasId" class="share-canvas" />
    <view v-if="hugCelebrating" class="hug-firework" aria-hidden="true">
      <text class="hug-firework-center">♥</text>
      <text
        v-for="spark in hugSparks"
        :key="spark.x"
        class="hug-firework-spark"
        :style="{
          '--spark-x': spark.x + 'rpx',
          '--spark-y': spark.y + 'rpx',
          '--spark-angle': spark.angle + 'deg',
          fontSize: spark.size + 'rpx',
        }"
        >♥</text
      >
    </view>
    <view v-if="editing" class="edit-section">
      <PageHeading title="编辑悄悄话" />
      <button
        class="ui-button"
        :disabled="editor.locked.value"
        :loading="isPageActionPending('whisper-own-edit-cancel')"
        @click="runPageAction(cancelEdit, 'whisper-own-edit-cancel')"
      >
        返回详情
      </button>
      <WhisperPostEditor :editor="editor" :open-verification="openPublishingVerification" />
    </view>
    <view v-else class="whisper-detail">
      <template v-if="post">
        <view class="whisper-detail-card">
          <WhisperContent :content="post" :linked-tags="!browseOnly" />
          <WishImages
            v-if="post.images?.length"
            :images="post.images"
            :whisper-post="{ id: post.id, version: post.content_version }"
            :anonymous="browseOnly"
          />
          <view v-if="!browseOnly" class="post-interactions">
            <WhisperHugButton :post="post" :toggle="hug" :disabled="actionsLocked" />
            <button class="post-action" @click="scrollToComments">
              <AppIcon name="chat" :size="28" /><text>评论 {{ post.comment_count }}</text>
            </button>
            <view class="post-tools">
              <FavoriteButton
                kind="whisper_post"
                :target-id="post.id"
                :favorited="post.favorited"
                compact
              />
              <button
                v-if="!manage"
                class="post-action post-share"
                :aria-expanded="share.open.value"
                :disabled="actionsLocked"
                :loading="isPageActionPending('whisper-share')"
                @click="runPageAction(requestShare, 'whisper-share')"
              >
                <AppIcon name="send" :size="32" /><text>分享</text>
              </button>
            </view>
          </view>
          <view v-if="!browseOnly && !manage && share.open.value" class="whisper-share-actions">
            <button
              open-type="share"
              class="ui-button"
              :disabled="!share.landscape.value || share.preparing.value"
            >
              转发给好友
            </button>
            <button
              class="ui-button"
              :disabled="!share.landscape.value || isPageActionPending('whisper-share-poster')"
              :loading="isPageActionPending('whisper-share-poster')"
              @click="runPageAction(share.sharePoster, 'whisper-share-poster')"
            >
              分享带码卡片
            </button>
            <text v-if="share.preparing.value" class="ui-meta">正在准备分享卡片…</text>
            <template v-if="share.error.value">
              <text class="ui-copy">{{ share.error.value }}</text>
              <button
                class="ui-button"
                :loading="isPageActionPending('whisper-share-retry')"
                @click="runPageAction(share.prepare, 'whisper-share-retry')"
              >
                重试
              </button>
            </template>
          </view>
        </view>
        <text v-if="browseOnly" class="ui-copy">点击微信的「前往小程序」可继续浏览。</text>
        <view v-else id="whisper-comments" @touchmove="commentLocation.interrupt"
          ><CommentFeedback
            :items="commentLocation.feedback.value"
            @jump="commentLocation.jump"
            @dismiss="commentLocation.dismiss"
          />
          <WhisperCommentPanel
            :post="post"
            :comments="comments"
            :location="located"
            :highlighted="commentLocation.highlighted.value"
            :editor="commentEditor"
            :can-write="canWriteComment"
            :login-required="!session.getToken()"
            :needs-verification="commentNeedsVerification"
            :can-block="canBlock"
            :has-more="!!cursor"
            :loading="busy"
            :disabled="actionsLocked"
            :error="commentsError"
            :open-comment="openComment"
            :open-verification="openPublishingVerification"
            :load-more="() => load(true)"
            :reload="() => load(!!cursor)"
            :block="block"
            @revealed="commentLocation.revealed"
          />
        </view>
        <view v-if="!browseOnly && (canReportPost || canBlockPost)" class="moderation-actions">
          <navigator
            v-if="canReportPost"
            class="ui-link moderation-link"
            :url="`/pages/whispers/report?kind=whisper_post&id=${encodeURIComponent(post.id)}`"
            >举报</navigator
          >
          <button
            v-if="canBlockPost"
            class="moderation-link"
            :disabled="actionsLocked"
            :loading="isPageActionPending('whisper-block-author')"
            @click="runPageAction(() => block(), 'whisper-block-author')"
          >
            屏蔽发布者
          </button>
        </view>
      </template>
      <view v-else-if="ownerPost" class="whisper-detail-card whisper-detail-status">
        <text class="whisper-status-title" role="heading">{{
          ownerPost.title || '这条悄悄话暂时无法查看'
        }}</text>
        <text class="ui-meta">{{
          ownerPost.hidden
            ? '运营已隐藏'
            : ownerPost.status === 'published' && ownerPost.public_visible !== true
              ? ownerPost.public_visible === false
                ? '暂不可见'
                : '状态待确认'
              : whisperStates[ownerPost.status]
        }}</text>
        <text v-if="ownerPost.body" class="ui-copy whitespace-pre-wrap">{{ ownerPost.body }}</text>
        <WishImages v-if="ownerPost.images?.length" :images="ownerPost.images" private-whisper />
        <text v-if="ownerPost.review_result?.decision === 'rejected'" class="ui-copy"
          >你发布的内容含有违规信息</text
        >
      </view>
      <template v-else-if="unavailable">
        <view class="whisper-detail-card">
          <text class="whisper-status-title" role="heading">内容暂时不可见</text>
        </view>
        <navigator
          v-if="!browseOnly && !sharedEntry"
          url="/pages/whispers/index"
          open-type="switchTab"
          class="ui-button"
        >
          返回悄悄话列表
        </navigator>
      </template>
      <view v-else-if="busy" class="whisper-detail-card">
        <text class="ui-state">正在加载这条悄悄话…</text>
      </view>
      <template v-else-if="error || notice">
        <view class="whisper-detail-card">
          <text class="whisper-status-title" role="heading">暂时无法打开这条悄悄话</text>
        </view>
        <button
          v-if="error && !retryReady"
          class="ui-button"
          :loading="isPageActionPending('whisper-detail-reload')"
          @click="runPageAction(() => load(), 'whisper-detail-reload')"
        >
          重新读取
        </button>
        <navigator
          v-if="!browseOnly && !sharedEntry"
          url="/pages/whispers/index"
          open-type="switchTab"
          class="ui-button"
        >
          返回悄悄话列表
        </navigator>
      </template>
      <button
        v-if="!browseOnly && (ownerPost?.allowed_actions.length || post?.viewer_is_author)"
        class="ui-button"
        :disabled="actionsLocked || editor.locked.value"
        :loading="isPageActionPending('whisper-own-edit')"
        @click="runPageAction(edit, 'whisper-own-edit')"
      >
        {{
          post?.viewer_is_author || ownerPost?.allowed_actions.includes('whisperPostUpdate')
            ? '编辑悄悄话'
            : '管理帖子'
        }}
      </button>
    </view>
    <button
      v-if="retryReady"
      class="ui-button"
      :disabled="writing"
      :loading="isPageActionPending('whisper-detail-retry')"
      @click="runPageAction(page.retry, 'whisper-detail-retry')"
    >
      核实本次操作
    </button>
    <AppNotice :message="notice" kind="info" />
    <AppNotice v-if="!unavailable" :message="error" :kind="retryReady ? 'uncertain' : 'error'" />
  </AppPage>
</template>
<style scoped lang="scss">
@use '@/styles/content-detail-actions.scss';

.whisper-share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 16rpx;
}
.share-canvas {
  position: fixed;
  left: -1000px;
  top: -1000px;
  width: 400px;
  height: 400px;
  pointer-events: none;
}
.whisper-detail,
.whisper-detail-status {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  min-width: 0;
}
.whisper-detail-card {
  min-width: 0;
  padding: 28rpx;
  border: 1px solid var(--theme-line);
  border-radius: 34rpx;
  background: var(--theme-surface);
}
.whisper-status-title {
  margin: 0;
  color: var(--theme-ink);
  font-size: 36rpx;
  font-weight: 680;
  overflow-wrap: anywhere;
}
.hug-firework {
  position: fixed;
  z-index: 1100;
  top: 50%;
  left: 50%;
  width: 0;
  height: 0;
  pointer-events: none;
}
.hug-firework-center,
.hug-firework-spark {
  position: absolute;
  display: block;
  line-height: 1;
  text-shadow: 0 0 16rpx #ffb54f;
}
.hug-firework-center {
  color: #ff6846;
  font-size: 92rpx;
  animation: hug-heart-pop 950ms ease-out both;
}
.hug-firework-spark {
  color: #ffad36;
  animation: hug-spark-fly 950ms ease-out both;
}
.hug-firework-spark:nth-child(2n) {
  color: #ff6c66;
}
@keyframes hug-heart-pop {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.35);
  }
  28% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1.14);
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -95%) scale(0.85);
  }
}
@keyframes hug-spark-fly {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.2);
  }
  30% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) translate(var(--spark-x), var(--spark-y))
      rotate(var(--spark-angle)) scale(0.85);
  }
}
.moderation-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 24rpx;
  padding: 0 8rpx;
}
.moderation-actions .moderation-link {
  display: flex;
  align-items: center;
  width: auto;
  min-height: 44px;
  margin: 0;
  padding: 0 4rpx;
  border: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 24rpx;
}
.moderation-actions button::after {
  border: 0;
}
</style>

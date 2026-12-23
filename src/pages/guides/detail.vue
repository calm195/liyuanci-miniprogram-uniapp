<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import AppNotice from '@/components/AppNotice.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  onHide,
  onLoad,
  onPullDownRefresh,
  onShareAppMessage,
  onShareTimeline,
  onShow,
  onUnload,
} from '@dcloudio/uni-app'
import AppIcon from '@/components/AppIcon.vue'
import AppPage from '@/components/AppPage.vue'
import FavoriteButton from '@/components/FavoriteButton.vue'
import GuideComments from '@/components/GuideComments.vue'
import GuideBody from '@/components/GuideBody.vue'
import SharedContentNavigation from '@/components/SharedContentNavigation.vue'
import UnverifiedBadge from '@/components/UnverifiedBadge.vue'
import { getGuide, guideCategoryLabel, setGuideLike, type GuideDetail } from '@/api/guides'
import { interactionKey } from '@/api/interactions'
import { useLogin } from '@/composables/use-login'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useCommentRecovery } from '@/stores/comment-recovery'
import { useUserStore } from '@/stores/user'
import { discardCommentLocation } from '@/composables/use-comment-location'
import { guideImageUrl } from '@/utils/guide-images'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { pendingOperationMessage } from '@/utils/operation-feedback'
import { brandFriendShare, brandTimelineShare, nativeShareQuery, shareCover } from '@/utils/share'
import {
  isShareBrowseOnly,
  prepareSharedContentBackStack,
  sharedContentPath,
} from '@/utils/shared-content-navigation'

const id = ref('')
const entry = ref<GuideDetail>()
const comments = ref<InstanceType<typeof GuideComments>>()
const favorite = ref<InstanceType<typeof FavoriteButton>>()
const busy = ref(false)
const retryable = ref(false)
const visible = ref(false)
const sharedEntry = ref(false)
const browseOnly = ref(false)
const error = ref('')
const liking = ref(false)
const pendingLike = ref<{ chosen: boolean; key: string }>()
const likeFeedback = ref('')
const missing = ref<string[]>([])
const checkingImage = ref(false)
const quarantined = ref<number | string>()
const { requestLogin } = useLogin()
const policy = useContentPublishingPolicyStore()
const recovery = useCommentRecovery()
const user = useUserStore()
let generation = 0
let visibilityGeneration = 0
const shareTarget = computed(() => {
  const item = entry.value
  // 只用公开接口已返回的攻略，加载和资格失效时回到品牌分享。
  return visible.value && !browseOnly.value && !busy.value && item?.id === id.value ? item : null
})

onShareAppMessage(() => {
  const item = shareTarget.value
  return item
    ? {
        title: item.title,
        imageUrl: publicCover(item) || shareCover,
        path: sharedContentPath('guide', item.id),
      }
    : brandFriendShare()
})
onShareTimeline(() => {
  const item = shareTarget.value
  return item
    ? {
        title: item.title,
        imageUrl: publicCover(item) || shareCover,
        query: nativeShareQuery(item.id),
      }
    : brandTimelineShare()
})

function publicCover(item: GuideDetail) {
  return (
    item.cover &&
    guideImageUrl(item.cover, 'thumbnail', { kind: 'public', guideId: item.id }, [item.cover.id])
  )
}

async function readAfterImageFailure(image: string, status: number) {
  if (!entry.value || !visible.value || checkingImage.value) return
  const previous = entry.value.public_revision
  quarantined.value = previous
  checkingImage.value = true
  const page = visibilityGeneration
  try {
    const fresh = await load(true, image, previous)
    if (
      page === visibilityGeneration &&
      fresh &&
      status !== 404 &&
      fresh.public_revision === previous
    ) {
      entry.value = undefined
      error.value = '攻略暂时不可见，请稍后查看。'
    }
  } finally {
    if (page === visibilityGeneration) checkingImage.value = false
  }
}

async function load(renew = false, failedImage?: string, failedRevision?: number | string) {
  if (!visible.value || !id.value) return
  const run = ++generation
  if (renew) {
    entry.value = undefined
  }
  busy.value = true
  retryable.value = false
  error.value = ''
  try {
    const fresh = await getGuide(id.value, browseOnly.value)
    if (run !== generation || !visible.value) return
    if (fresh?.id !== id.value) throw new Error('攻略读取结果不完整')
    if (
      quarantined.value !== fresh.public_revision &&
      entry.value?.public_revision !== fresh.public_revision
    )
      missing.value = []
    if (
      failedImage &&
      fresh.public_revision === failedRevision &&
      !missing.value.includes(failedImage)
    )
      missing.value = [...missing.value, failedImage]
    quarantined.value = undefined
    entry.value = fresh
    return entry.value
  } catch (failure) {
    if (run !== generation) return
    retryable.value = !(
      failure instanceof RequestError && [401, 403, 404, 410].includes(failure.statusCode)
    )
    if (!retryable.value) {
      delete recovery.guides[id.value]
      discardCommentLocation('guide', id.value)
    }
    entry.value = undefined
    error.value =
      failure instanceof RequestError && [403, 404].includes(failure.statusCode)
        ? '内容暂时不可见。'
        : '暂时无法读取攻略，请重试。'
  } finally {
    if (run === generation) busy.value = false
  }
}

function continueAfterLogin(apply: (current: GuideDetail) => Promise<void> | void) {
  const guide = id.value
  const page = visibilityGeneration
  const stillHere = () =>
    visible.value && !browseOnly.value && id.value === guide && visibilityGeneration === page
  if (!stillHere() || entry.value?.id !== guide) return
  requestLogin(async () => {
    const account = user.user?.id
    const epoch = session.getEpoch()
    const active = () =>
      stillHere() &&
      session.getEpoch() === epoch &&
      !!session.getToken() &&
      !!account &&
      user.user?.id === account &&
      user.validated
    if (!active()) return
    const fresh = await load(true)
    if (!fresh || !active()) return
    // 评论和收藏入口随详情重新挂载。继续操作前再核对页面、账号和当前攻略。
    await nextTick()
    if (active() && entry.value === fresh) await apply(fresh)
  })
}

async function like(chosen?: boolean) {
  if (!visible.value || browseOnly.value || !entry.value || liking.value) return
  if (!session.getToken()) {
    const intent = !entry.value.liked
    continueAfterLogin(async (fresh) => {
      if (typeof fresh.liked === 'boolean' && fresh.liked !== intent) await like(intent)
    })
    return
  }
  const account = session.getEpoch()
  const guide = id.value
  const active = () => account === session.getEpoch() && guide === id.value
  const command = pendingLike.value ?? {
    chosen: chosen ?? !entry.value.liked,
    key: interactionKey(),
  }
  pendingLike.value = command
  liking.value = true
  likeFeedback.value = ''
  try {
    const result = await setGuideLike(guide, command.chosen, command.key)
    if (!active()) return
    if (typeof result?.liked !== 'boolean') throw new RequestError('点赞回执不完整。', -2)
    pendingLike.value = undefined
    if (visible.value) {
      uni.$emit('app:notice', {
        message: command.chosen ? '已点赞。' : '已取消点赞。',
        kind: 'success',
      })
      await load()
    }
  } catch (failure) {
    if (!active()) return
    const known =
      failure instanceof RequestError &&
      failure.statusCode >= 400 &&
      failure.statusCode < 500 &&
      ![408, 429].includes(failure.statusCode)
    if (known) pendingLike.value = undefined
    if (visible.value)
      likeFeedback.value = known
        ? '当前攻略无法完成点赞操作，请核对攻略状态。'
        : pendingOperationMessage(failure, command.chosen ? '点赞' : '取消点赞', '核实本次点赞操作')
  } finally {
    if (active()) liking.value = false
  }
}

function favoriteAfterLogin(chosen: boolean) {
  continueAfterLogin(async (fresh) => {
    if (typeof fresh.favorited === 'boolean' && fresh.favorited !== chosen)
      await favorite.value?.toggle(chosen)
  })
}

function commentAfterLogin() {
  continueAfterLogin(() => comments.value?.compose())
}

function scrollToComments() {
  void uni.pageScrollTo({ selector: '#guide-comments', duration: 200 })
}

watch(
  () => session.getEpoch(),
  () => {
    entry.value = undefined
    pendingLike.value = undefined
    likeFeedback.value = ''
    liking.value = false
    generation++
    void load()
  },
  { flush: 'sync' },
)
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id : ''
  sharedEntry.value = query?.shared === '1'
  browseOnly.value = isShareBrowseOnly()
  if (!id.value) error.value = '攻略链接不完整。'
})
onShow(async () => {
  visible.value = true
  browseOnly.value = isShareBrowseOnly()
  if (
    sharedEntry.value &&
    id.value &&
    (await prepareSharedContentBackStack(sharedContentPath('guide', id.value)))
  )
    return
  if (!visible.value) return
  if (!browseOnly.value) void policy.refresh()
  void load(true)
})
function leave() {
  visible.value = false
  visibilityGeneration++
  generation++
  entry.value = undefined
  missing.value = []
  checkingImage.value = false
}
onHide(leave)
onUnload(leave)
onPullDownRefresh(async () => {
  try {
    await load()
    await comments.value?.load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>

<template>
  <AppPage responsive-padding :hide-entry-prompts="browseOnly" :hide-entry-guide="sharedEntry">
    <SharedContentNavigation v-if="sharedEntry && !browseOnly" kind="guide" />
    <view v-if="entry" class="ui-section detail-panel">
      <text class="category-pill">{{ guideCategoryLabel(entry.category) }}</text>
      <text class="ui-section-title detail-title">{{ entry.title }}</text>
      <view class="detail-author">
        <text class="ui-meta">{{ entry.author?.label || '同学' }}</text>
        <UnverifiedBadge v-if="entry.author_unverified" />
      </view>
      <view class="detail-document">
        <GuideBody
          :key="entry.id + '-' + entry.public_revision"
          :blocks="entry.body_blocks"
          :image-ids="entry.image_ids"
          :images="entry.images"
          :version="entry.public_revision"
          :scope="{ kind: 'public', guideId: entry.id }"
          :missing="missing"
          :detached="browseOnly"
          @invalidated="readAfterImageFailure"
        />
      </view>
      <view v-if="!browseOnly" class="post-interactions guide-interactions">
        <button
          class="post-action"
          :class="{ liked: entry.liked }"
          :aria-pressed="entry.liked"
          :disabled="liking"
          :loading="isPageActionPending('guide-like')"
          @click="runPageAction(like, 'guide-like')"
        >
          <AppIcon name="thumb-up" :active="entry.liked" :size="30" />
          <text>
            {{ pendingLike && !liking ? '核实点赞' : entry.liked ? '已赞' : '点赞' }}
            {{ entry.like_count }}
          </text>
        </button>
        <button class="post-action" @click="scrollToComments">
          <AppIcon name="chat" :size="28" /><text>评论 {{ entry.comment_count }}</text>
        </button>
        <view class="post-tools">
          <FavoriteButton
            ref="favorite"
            kind="guide"
            :target-id="entry.id"
            :favorited="entry.favorited"
            :count="entry.favorite_count"
            compact
            defer-login
            @guest="favoriteAfterLogin"
            @change="load()"
          />
          <button class="post-action post-share" open-type="share" :disabled="!shareTarget">
            <AppIcon name="send" :size="32" /><text>分享</text>
          </button>
        </view>
      </view>
      <text v-if="browseOnly" class="ui-copy">点击微信的「前往小程序」继续操作。</text>
      <AppNotice :message="likeFeedback" :kind="pendingLike ? 'uncertain' : 'error'" />
    </view>
    <view v-if="entry && !browseOnly" id="guide-comments">
      <GuideComments
        ref="comments"
        :key="entry.id"
        :guide-id="entry.id"
        :comment-count="entry.comment_count"
        :active="visible"
        :can-comment="entry.can_comment"
        @changed="load()"
        @login-compose="commentAfterLogin"
      />
    </view>
    <text v-if="busy && !entry" class="ui-state">正在读取攻略…</text>
    <AppNotice :message="error" kind="error" />
    <AutomaticRead
      scope="guides/detail"
      :enabled="!!(error && id && retryable)"
      :busy="busy || checkingImage"
      @read="load(true)"
    />
  </AppPage>
</template>

<style scoped lang="scss">
@use '@/styles/content-detail-actions.scss';

.detail-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14rpx;
  justify-items: start;
}
.detail-document {
  width: 100%;
  min-width: 0;
}
.detail-title {
  font-size: 44rpx;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.detail-author {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14rpx;
}
.detail-body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.revision {
  color: var(--theme-brand);
}
.guide-interactions {
  width: 100%;
  margin-top: 14rpx;
}
.guide-interactions .liked {
  color: var(--theme-teal);
  font-weight: 650;
}
.media-grid {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12rpx;
}
.media-grid image {
  width: 100%;
  height: 136rpx;
  border-radius: 12rpx;
  background: var(--theme-mint);
}
</style>

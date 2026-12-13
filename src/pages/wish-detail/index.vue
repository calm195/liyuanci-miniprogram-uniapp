<script setup lang="ts">
import DetailTopics from '@/components/DetailTopics.vue'
import { articleTopics } from '@/utils/hashtags'
import { useLogin } from '@/composables/use-login'
const { requestLogin } = useLogin()
import { openMainPage } from '@/utils/navigation'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import ShareActions from '@/components/ShareActions.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppPage from '@/components/AppPage.vue'
import SharedContentNavigation from '@/components/SharedContentNavigation.vue'
import ProfileAvatar from '@/components/ProfileAvatar.vue'
import IdentityTags from '@/components/IdentityTags.vue'
import UnverifiedBadge from '@/components/UnverifiedBadge.vue'
import ContentStats from '@/components/ContentStats.vue'
import FavoriteButton from '@/components/FavoriteButton.vue'
import WishImages from '@/components/WishImages.vue'
import WishComments from '@/components/WishComments.vue'
import { useWishCommentCommands } from '@/stores/wish-comment-commands'
import { discardCommentLocation } from '@/composables/use-comment-location'
import { useContentView } from '@/composables/use-content-view'
import { computed, nextTick, ref, watch } from 'vue'
import {
  onLoad,
  onShow,
  onHide,
  onPageScroll,
  onUnload,
  onShareAppMessage,
  onShareTimeline,
} from '@dcloudio/uni-app'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useWishStore } from '@/stores/wishes'
import { useActionRecoveryStore } from '@/stores/action-recovery'
import type { WishActionRecovery } from '@/stores/action-recovery'
import WishSupportButton from '@/components/WishSupportButton.vue'
import { getOwnWish, getWish, getPublicWish, changeWishState } from '@/api/wishes'
import type { WishLifecycleAction } from '@/api/wishes'
import type { WishPublicContent, WishResult } from '@/types/wish'
import { categories, campuses, rewards } from '@/types/wish'
import { canWishAction } from '@/utils/actions'
import { canApplyToWish } from '@/utils/application'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { wishStateLabels, wishContentNotice } from '@/utils/wish'
import { displayTime } from '@/utils/time'
import { resolveShare } from '@/api/stories'
import { isPublicContent } from '@/utils/story'
import { shareReference } from '@/utils/share'
import { useContentShare } from '@/composables/use-content-share'
import { useHiddenWishes } from '@/composables/use-hidden-wishes'
import { openWishActionGate, type WishActionReady } from '@/composables/use-wish-action-return'
import {
  isShareBrowseOnly,
  prepareSharedContentBackStack,
  sharedContentPath,
} from '@/utils/shared-content-navigation'

const user = useUserStore()
const publishingPolicy = useContentPublishingPolicyStore()
const recovery = useActionRecoveryStore()
const recordView = useContentView('wish')
const hiddenWishes = useHiddenWishes()
const menuOpen = ref(false)
const shareOpen = ref(false)
const demo = useWishStore()
const id = ref('')
const commentRecovery = useWishCommentCommands()
function discardComments(target: string) {
  commentRecovery.remove(target)
  discardCommentLocation('wish', target)
}
const reference = ref<string>()
const sharedEntry = ref(false)
const manage = ref(false)
const publicShare = ref<WishPublicContent | null>(null)
const wish = ref<WishResult | null>(null)
const busy = ref(false)
const writing = ref(false)
const pendingAction = ref<WishActionRecovery | null>(null)
const error = ref('')
const unavailable = ref(false)
const notice = ref('')
const actionError = ref('')
const openingAction = ref(false)
const browseOnly = ref(false)
const refreshExpiry = ref(false)
const snapshotEpoch = ref(-1)
const snapshotOwner = ref('')
type ViewerState = Pick<
  WishResult,
  | 'allowed_actions'
  | 'application_in_progress'
  | 'application_requires_owner_verification'
  | 'favorited'
  | 'support'
>
const sharedViewer = ref<(ViewerState & { owner: string; epoch: number; isOwner: boolean }) | null>(
  null,
)
const resolvedId = ref('')
const publicSnapshot = ref<WishResult | null>(null)
let generation = 0
let writeGeneration = 0
let openingGeneration = 0
let visible = false
type SharedAction = 'share' | 'apply' | 'progress' | 'report' | 'block'
let actionReturn: {
  action: SharedAction
  target: string
  scrollTop: number
  ready?: WishActionReady
} | null = null
let readScrollTop = 0
onPageScroll((event) => {
  readScrollTop = event.scrollTop
})

// 分享始终使用公开投影。会话切换时只允许留下之前已核对的公开数据。
const viewer = computed(() => {
  const value = sharedViewer.value
  return user.validated && value?.owner === user.user?.id && value?.epoch === session.getEpoch()
    ? value
    : null
})
const currentWish = computed(() => {
  if (sharedEntry.value) return wish.value
  if (
    snapshotEpoch.value !== session.getEpoch() ||
    snapshotOwner.value !== (user.user?.id || '') ||
    (snapshotOwner.value && !user.validated)
  )
    return publicSnapshot.value
  return wish.value
})
const publicContent = computed(() => {
  const value = currentWish.value
  if (!value || value.privacy_review_required || value.hidden) return null
  if (value.current_state !== 'published') return value.participant ?? null
  if (value === publicSnapshot.value) return value.public ?? null
  const projection = publicShare.value
  return projection &&
    (value.content_version === undefined || projection.content_version === value.content_version)
    ? projection
    : null
})
const content = computed(() => {
  const value = currentWish.value
  if (!value || value.privacy_review_required) return null
  return publicContent.value || value.own_content || null
})
const publicAvailable = computed(
  () =>
    !!publicContent.value &&
    currentWish.value?.current_state === 'published' &&
    !currentWish.value.privacy_review_required,
)
const linkTags = computed(() => publicAvailable.value)
const article = computed(() =>
  articleTopics(content.value?.title || '', content.value?.body || '', content.value?.topics),
)
const detailImages = computed(() =>
  publicContent.value ? (publicContent.value.images ?? []) : (currentWish.value?.images ?? []),
)
const isOwner = computed(
  () =>
    viewer.value?.isOwner === true ||
    currentWish.value?.is_owner === true ||
    !!currentWish.value?.own_content ||
    publicContent.value?.is_owner === true ||
    (!!user.validated && !!user.user?.id && publicContent.value?.author?.id === user.user.id),
)
const supportState = computed(() => viewer.value?.support ?? currentWish.value?.support)
const favorited = computed(
  () => viewer.value?.favorited ?? currentWish.value?.favorited ?? publicContent.value?.favorited,
)
const publicNotice = computed(() =>
  wishContentNotice(content.value, publicContent.value, currentWish.value?.content_version),
)
const applicationNeedsOwnerVerification = computed(
  () =>
    viewer.value?.application_requires_owner_verification ??
    currentWish.value?.application_requires_owner_verification === true,
)
const sharedActions = computed(
  () =>
    !config.useMock &&
    publicAvailable.value &&
    !isOwner.value &&
    !applicationNeedsOwnerVerification.value,
)
const applicationInProgress = computed(
  () =>
    viewer.value?.application_in_progress ?? currentWish.value?.application_in_progress === true,
)
const moderationAvailable = computed(
  () => !config.useMock && !!publicContent.value && !isOwner.value,
)
const commentsRequested = ref(false)
const commentsSection = ref<{ prepareRefresh: () => () => Promise<void> } | null>(null)
const commentsAvailable = computed(() => !config.useMock && publicAvailable.value)
const canCreateComment = computed(() =>
  publishingPolicy.current
    ? (viewer.value?.allowed_actions ?? currentWish.value?.allowed_actions)?.includes(
        'wishCommentCreate',
      ) === true
    : undefined,
)
async function openComments() {
  if (!visible || busy.value || !commentsAvailable.value) return
  const current = generation
  await nextTick()
  if (!visible || current !== generation || !commentsAvailable.value) return
  uni.pageScrollTo({
    selector: '#wish-comments',
    offsetTop: -12,
    duration: 250,
    fail: () => {
      if (visible && current === generation)
        actionError.value = '暂时无法定位评论区，请向下滑动查看。'
    },
  })
}
watch([commentsAvailable, busy], () => {
  if (!commentsRequested.value || !commentsAvailable.value || busy.value) return
  commentsRequested.value = false
  void openComments()
})
const contentHidden = computed(() => hiddenWishes.hidden.value.has(currentWish.value?.id || ''))
function toggleContentVisibility() {
  const target = currentWish.value?.id
  if (!target || !moderationAvailable.value || busy.value || openingAction.value) return
  actionError.value = ''
  notice.value = ''
  if (browseOnly.value) {
    actionError.value = '请先点击微信的「前往小程序」，再继续操作。'
    return
  }
  try {
    notice.value = hiddenWishes.toggle(target) ? '已标记为不看此内容。' : '已取消不看此内容。'
    menuOpen.value = false
  } catch {
    actionError.value = '设置保存失败，请重试。'
  }
}
const {
  target: shareTarget,
  friendShare,
  timelineShare,
} = useContentShare('wish', () => {
  const value = currentWish.value
  const projection = publicContent.value
  if (
    browseOnly.value ||
    busy.value ||
    writing.value ||
    pendingAction.value ||
    value?.current_state !== 'published' ||
    value.privacy_review_required ||
    (value.expires_at && !(Date.parse(value.expires_at) > Date.now())) ||
    !projection ||
    projection.id !== value.id ||
    (value.content_version !== undefined && projection.content_version !== value.content_version)
  )
    return null
  return projection
})
// uni-app 在页面脚本中识别这两个钩子并注册微信原生菜单回调。
onShareAppMessage(friendShare)
onShareTimeline(timelineShare)
const operations = {
  withdraw: 'postWishesIdWithdraw',
  rollback: 'postWishesIdRollback',
  complete: 'postWishesIdComplete',
  'exception-exit': 'postWishesIdExceptionExit',
} as const
function allowed(action: WishLifecycleAction) {
  return (
    !browseOnly.value &&
    !pendingAction.value &&
    !config.useMock &&
    config.wishWritesReady &&
    hasWishAction(operations[action])
  )
}
function hasWishAction(operation: string) {
  const value = currentWish.value
  if (!value) return false
  const scope = viewer.value
  return canWishAction(
    user.user,
    user.validated,
    scope ? { ...value, allowed_actions: scope.allowed_actions } : value,
    value.id,
    operation,
    publishingPolicy.requiresVerification('wish'),
  )
}
const editable = computed(
  () => !browseOnly.value && !pendingAction.value && hasWishAction('putWishesIdContent'),
)
const canManage = computed(
  () =>
    editable.value ||
    allowed('withdraw') ||
    allowed('complete') ||
    allowed('exception-exit') ||
    (['matching', 'realized'].includes(currentWish.value?.current_state || '') &&
      allowed('rollback')),
)
const publicActionsAvailable = computed(() => !config.useMock && publicAvailable.value)
const showOwnerApplications = computed(
  () =>
    !config.useMock &&
    !browseOnly.value &&
    isOwner.value &&
    !applicationNeedsOwnerVerification.value &&
    !currentWish.value?.privacy_review_required,
)
const showMore = computed(() => moderationAvailable.value || canManage.value)
const articleMeta = computed(() => {
  const value = content.value
  const reward = value?.reward_method
    ? value.reward_text?.trim() || rewards.find((item) => item.value === value.reward_method)?.label
    : ''
  return [
    categories.find((item) => item.value === value?.category)?.label,
    campuses.find((item) => item.value === value?.campus)?.label,
    reward ? `报答：${reward}` : '',
  ].filter(Boolean)
})
const stats = computed(() => ({
  applications: publicContent.value?.application_count ?? currentWish.value?.application_count,
  comments: publicContent.value?.comment_count ?? currentWish.value?.comment_count,
  views: publicContent.value?.view_count ?? currentWish.value?.view_count,
}))

function clearProjection() {
  wish.value = null
  publicShare.value = null
  sharedViewer.value = null
  publicSnapshot.value = null
  snapshotEpoch.value = -1
  snapshotOwner.value = ''
  refreshExpiry.value = false
}
function selectRefreshExpiry(event: unknown) {
  const value = (event as { detail?: { value?: unknown } } | null)?.detail?.value
  if (typeof value === 'boolean' && !busy.value && !writing.value) refreshExpiry.value = value
}
function publicResult(value: WishResult, projection: WishPublicContent): WishResult {
  const { id, version, expires_at, support, application_count, comment_count, view_count } = value
  const publicFields = { ...projection }
  delete publicFields.is_owner
  delete publicFields.favorited
  return {
    id,
    version,
    expires_at,
    current_state: 'published',
    allowed_actions: [],
    content_version: projection.content_version,
    public: publicFields,
    support: support && { support_count: support.support_count, supported: false },
    application_count,
    application_requires_owner_verification: value.application_requires_owner_verification,
    comment_count,
    view_count,
  }
}
function saveSharedViewer(scoped: WishResult, owner: string, epoch: number) {
  sharedViewer.value = {
    owner,
    epoch,
    isOwner: scoped.is_owner === true || !!scoped.own_content || scoped.public?.is_owner === true,
    allowed_actions: scoped.allowed_actions,
    support: scoped.support,
    favorited: scoped.public?.favorited ?? scoped.favorited,
    application_in_progress: scoped.application_in_progress,
    application_requires_owner_verification: scoped.application_requires_owner_verification,
  }
}
async function load() {
  const current = ++generation
  const epoch = session.getEpoch()
  const isCurrent = () => visible && current === generation && epoch === session.getEpoch()
  let targetId = id.value
  error.value = ''
  unavailable.value = false
  busy.value = true
  try {
    if (reference.value !== undefined) {
      if (!reference.value) throw new Error('分享引用无效')
      const resolved = await resolveShare(reference.value)
      if (!isCurrent()) return
      if (resolved?.target_kind !== 'wish' || !isPublicContent(resolved.target))
        throw new Error('分享内容不可用')
      targetId = resolved.target.id
    }
    if (!targetId) throw new Error('心愿链接无效')
    resolvedId.value = targetId
    if (!browseOnly.value && !config.useMock && session.getToken()) {
      await Promise.all([publishingPolicy.refresh(), user.refresh(false, true).catch(() => {})])
      if (!isCurrent()) return
    }
    const result =
      config.useMock && !sharedEntry.value
        ? demo.demoWishes.find((item) => item.id === targetId)
        : await (sharedEntry.value
            ? getPublicWish(targetId)
            : manage.value
              ? getOwnWish(targetId)
              : getWish(targetId, false, true))
    if (!isCurrent()) return
    if (result?.id !== targetId) throw new Error('心愿不存在或当前不可查看。')
    let projection =
      result.current_state === 'published' && !result.privacy_review_required && !result.hidden
        ? result.public
        : undefined
    if (
      !config.useMock &&
      !projection &&
      !sharedEntry.value &&
      result.own_content &&
      !result.hidden &&
      result.current_state === 'published' &&
      !result.privacy_review_required
    ) {
      // 作者会话拿到的原稿仅供管理。公开详情与原生分享使用审核通过的文本。
      projection = (await getPublicWish(targetId).catch(() => null))?.public
      if (!isCurrent()) return
    }
    if (
      projection &&
      (projection.id !== targetId ||
        !isPublicContent(projection) ||
        (result.content_version !== undefined &&
          projection.content_version !== result.content_version))
    )
      projection = undefined
    if (sharedEntry.value && !projection) throw new Error('分享内容不可用')
    const owner = user.user?.id
    const scoped =
      sharedEntry.value && !browseOnly.value && owner && user.validated
        ? await getWish(targetId, false, true).catch((failure: unknown) => {
            // 第二次读取若已明确撤权或下架，第一次读到的公开正文也必须收起。
            if (failure instanceof RequestError && [401, 403, 404].includes(failure.statusCode))
              throw failure
            return null
          })
        : null
    if (!isCurrent()) return
    if (
      scoped &&
      (scoped.id !== targetId ||
        scoped.current_state !== 'published' ||
        scoped.privacy_review_required ||
        (scoped.content_version !== undefined &&
          scoped.content_version !== projection?.content_version))
    )
      throw new Error('分享内容不可用')
    if (
      publicShare.value?.id !== projection?.id ||
      publicShare.value?.content_version !== projection?.content_version
    )
      shareOpen.value = false
    sharedViewer.value = null
    if (scoped && owner && user.validated && owner === user.user?.id)
      saveSharedViewer(scoped, owner, epoch)
    publicShare.value = projection ?? null
    if (!projection) discardComments(targetId)
    publicSnapshot.value = projection ? publicResult(result, projection) : null
    wish.value = sharedEntry.value ? publicSnapshot.value : result
    snapshotEpoch.value = epoch
    snapshotOwner.value = owner || ''
    if (!config.useMock && projection) void recordView(targetId)
    return true
  } catch (failure) {
    if (!isCurrent()) return
    clearProjection()
    shareOpen.value = false
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if ([401, 403, 404, 410].includes(status)) discardComments(targetId)
    unavailable.value =
      status === 401 || status === 403 || status === 404 || !(failure instanceof RequestError)
    error.value = unavailable.value ? '内容暂时不可见。' : '详情读取失败，请刷新后重试。'
  } finally {
    if (visible && current === generation) busy.value = false
  }
}
async function refreshInteractionTarget(target: string) {
  await load()
  return visible && publicAvailable.value && currentWish.value?.id === target
}
function openPage(url: string) {
  return new Promise<void>((resolve, reject) => {
    uni.navigateTo({ url, success: () => resolve(), fail: reject })
  })
}
async function openSharedAction(action: SharedAction) {
  const target = currentWish.value?.id || ''
  const author = publicContent.value?.author?.id
  if (
    !(action === 'share'
      ? publicActionsAvailable.value
      : action === 'progress'
        ? applicationInProgress.value
        : action === 'apply'
          ? sharedActions.value
          : moderationAvailable.value) ||
    !target ||
    busy.value ||
    openingAction.value
  )
    return
  menuOpen.value = false
  if (browseOnly.value) {
    actionError.value = '请先点击微信的「前往小程序」，再继续操作。'
    return
  }
  const current = generation
  const active = () => visible && current === generation && currentWish.value?.id === target
  async function openGate() {
    const owner = user.user?.id
    const epoch = session.getEpoch()
    const intent: NonNullable<typeof actionReturn> = { action, target, scrollTop: readScrollTop }
    actionReturn = intent
    try {
      await openWishActionGate('verification', (ready) => {
        if (actionReturn !== intent) return
        intent.ready = ready && ready.owner === owner && ready.epoch === epoch ? ready : undefined
      })
    } catch (failure) {
      if (actionReturn === intent) actionReturn = null
      throw failure
    }
  }
  const opening = ++openingGeneration
  openingAction.value = true
  actionError.value = ''
  try {
    if (session.getToken()) {
      try {
        await user.refresh(false, true)
      } catch (failure) {
        if (session.getToken()) throw failure
      }
    }
    if (!active()) return
    if (!session.getToken()) {
      requestLogin(async () => {
        await load()
        if (visible && currentWish.value?.id === target) await openSharedAction(action)
      })
      return
    }
    if (!user.validated || !user.user) throw new Error('资格读取失败')
    if (user.user.verification !== 'verified') {
      await openGate()
      return
    }
    const account = user.user
    const epoch = session.getEpoch()
    // 展示仍用匿名公开投影，操作资格使用同一心愿的最新会话投影。
    if (action === 'share') {
      if (shareOpen.value) {
        shareOpen.value = false
        return
      }
      const latest = await getPublicWish(target)
      if (!active() || epoch !== session.getEpoch() || account.id !== user.user?.id) return
      if (
        latest?.id !== target ||
        latest.current_state !== 'published' ||
        latest.privacy_review_required ||
        latest.public?.content_version !== publicContent.value?.content_version ||
        !shareTarget.value
      ) {
        await load()
        if (visible) actionError.value = '该心愿状态已变化，请重新核对。'
        return
      }
      shareOpen.value = true
      return
    }
    const scoped = await getWish(target, false, true)
    if (
      !active() ||
      epoch !== session.getEpoch() ||
      !user.validated ||
      user.user?.id !== account.id
    )
      return
    if (action === 'apply' && scoped?.application_requires_owner_verification) {
      await load()
      if (visible) actionError.value = '发布者完成学生认证后才能接受应愿。'
      return
    }
    if (
      scoped?.privacy_review_required ||
      (publicAvailable.value && scoped?.content_version !== publicContent.value?.content_version)
    ) {
      await load()
      if (visible) actionError.value = '该心愿状态已变化，请重新核对。'
      return
    }
    if (
      scoped?.id !== target ||
      ((action === 'apply' || action === 'progress') && scoped.current_state !== 'published') ||
      scoped.privacy_review_required ||
      scoped.own_content ||
      (scoped.public || scoped.participant)?.id !== target ||
      scoped.is_owner === true ||
      (scoped.public || scoped.participant)?.is_owner === true ||
      (scoped.public || scoped.participant)?.author?.id === account.id
    ) {
      actionError.value = '该心愿当前不可操作，请刷新后查看。'
      return
    }
    const queryId = encodeURIComponent(target)
    if (action === 'apply' && scoped.application_in_progress) {
      if (sharedEntry.value) saveSharedViewer(scoped, account.id, epoch)
      else wish.value = scoped
    } else if (action === 'progress' && scoped.application_in_progress) {
      await openPage('/pages/applications/index')
    } else if (action === 'apply' && canApplyToWish(user.user, user.validated, scoped)) {
      await openPage(`/pages/applications/index?wishId=${queryId}`)
    } else if (
      action === 'report' &&
      ['postReports', 'getReportTypes'].every((permission) =>
        user.user?.allowed_actions.includes(permission),
      )
    ) {
      await openPage(`/pages/report/index?kind=wish&id=${queryId}`)
    } else if (
      action === 'block' &&
      (scoped.public || scoped.participant)?.author &&
      (scoped.public || scoped.participant)?.author?.id === author
    ) {
      await openPage(
        `/pages/blacklist/index?targetId=${encodeURIComponent(author || '')}&sourceId=${queryId}&sourceKind=wish`,
      )
    } else {
      actionError.value = '当前账号或心愿状态不支持此操作。'
    }
  } catch (failure) {
    if (!active()) return
    if (failure instanceof RequestError && [403, 404].includes(failure.statusCode)) {
      await load()
      if (visible) actionError.value = '该心愿当前不可操作，请刷新后查看。'
    } else actionError.value = '暂时无法进入操作，请重试。'
  } finally {
    if (opening === openingGeneration) openingAction.value = false
  }
}
async function showDetail() {
  visible = true
  browseOnly.value = sharedEntry.value && isShareBrowseOnly()
  if (
    sharedEntry.value &&
    (await prepareSharedContentBackStack(sharedContentPath('wish', id.value, reference.value)))
  )
    return
  if (!visible) return
  const intent = actionReturn
  actionReturn = null
  await load()
  if (visible && intent && currentWish.value?.id === intent.target) {
    await nextTick()
    if (visible && currentWish.value?.id === intent.target && intent.scrollTop > 0)
      uni.pageScrollTo({ scrollTop: intent.scrollTop, duration: 0 })
  }
  if (
    visible &&
    intent?.ready &&
    intent.target === currentWish.value?.id &&
    intent.ready.owner === user.user?.id &&
    intent.ready.epoch === session.getEpoch()
  )
    await openSharedAction(intent.action)
}
function confirmAction(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    uni.showModal({
      title: '确认操作',
      content: message,
      confirmText: '确认',
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    })
  })
}
async function act(action: WishLifecycleAction, target?: 'matching' | 'published') {
  if (busy.value || writing.value || !allowed(action)) return
  const selected = currentWish.value!
  const writeId = ++writeGeneration
  const current = generation
  const epoch = session.getEpoch()
  const owner = user.user?.id
  const refresh = target === 'published' && refreshExpiry.value
  const isCurrent = () =>
    visible &&
    current === generation &&
    epoch === session.getEpoch() &&
    owner === user.user?.id &&
    writeId === writeGeneration
  const messages = {
    withdraw: '撤下后将不再公开，旧申请会失效。是否继续？',
    rollback:
      target === 'matching'
        ? '恢复原应愿人与原会话。是否继续？'
        : `回退将解除当前匹配，旧申请失效、旧会话只读。${refresh ? '刷新期限后需重新审核。' : '保留原截止时间，已到期时不会重新公开。'}是否继续？`,
    complete: '确认实现后聊天将只读，待审消息会取消。是否确认心愿已实现？',
    'exception-exit':
      '仅符合处罚或拉黑退出条件时可解除匹配；退出后心愿撤回，旧会话只读。是否继续？',
  }
  writing.value = true
  error.value = ''
  notice.value = ''
  try {
    if (!(await confirmAction(messages[action]))) return
    // 确认弹窗也可能跨越会话或页面生命周期，确认后再次核对当前对象与动作。
    if (!isCurrent() || currentWish.value !== selected || !allowed(action)) return
    if (action === 'rollback' && !target) return
    pendingAction.value = {
      kind: 'wish',
      wish: { id: selected.id, version: selected.version },
      action,
      key: `wish-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...(action === 'rollback' && target ? { rollback: { target, refresh_expiry: refresh } } : {}),
      epoch,
      owner: owner || '',
    }
    if (!recovery.save(`wish:${selected.id}`, pendingAction.value)) {
      pendingAction.value = null
      error.value = '当前会话未确认或已有待确认操作，请重新进入页面核对。'
      return
    }
    await executeAction(isCurrent, writeId)
  } catch (failure) {
    if (isCurrent()) error.value = failure instanceof Error ? failure.message : '操作未完成。'
  } finally {
    if (writeId === writeGeneration) writing.value = false
  }
}
async function executeAction(active: () => boolean, writeId: number) {
  const command = pendingAction.value
  if (!command) return
  try {
    await changeWishState(command.wish, command.action, command.key, command.rollback)
    if (!active()) return
    recovery.remove(`wish:${command.wish.id}`, command.key)
    pendingAction.value = null
    await load()
    if (visible && command.epoch === session.getEpoch() && writeId === writeGeneration)
      notice.value = '操作已受理，请以重新读取的心愿状态为准。'
  } catch (failure) {
    if (!active()) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
      recovery.remove(`wish:${command.wish.id}`, command.key)
      pendingAction.value = null
      clearProjection()
      if (status === 409) {
        await load()
        if (visible && command.epoch === session.getEpoch() && writeId === writeGeneration)
          notice.value = '心愿状态已变化，已重新读取，请确认后手动操作。'
      } else error.value = '操作未完成，请刷新当前资格和心愿后重试。'
    } else error.value = '操作结果尚未确认，请使用原请求重试。'
  }
}
async function retryAction() {
  const command = pendingAction.value
  if (
    !command ||
    !visible ||
    busy.value ||
    writing.value ||
    !user.validated ||
    command.epoch !== session.getEpoch() ||
    command.owner !== user.user?.id
  )
    return
  const writeId = ++writeGeneration
  const current = generation
  const active = () =>
    visible &&
    current === generation &&
    writeId === writeGeneration &&
    command.epoch === session.getEpoch() &&
    command.owner === user.user?.id
  writing.value = true
  error.value = ''
  try {
    await executeAction(active, writeId)
  } finally {
    if (writeId === writeGeneration) writing.value = false
  }
}
function leave() {
  menuOpen.value = false
  shareOpen.value = false
  visible = false
  generation++
  writeGeneration++
  openingGeneration++
  pendingAction.value = null
  clearProjection()
  busy.value = false
  writing.value = false
  notice.value = ''
  actionError.value = ''
  openingAction.value = false
  unavailable.value = false
  error.value = ''
}
watch(
  [() => user.user?.id, () => session.getEpoch()],
  () => {
    shareOpen.value = false
    sharedViewer.value = null
    if (
      pendingAction.value &&
      (pendingAction.value.owner !== user.user?.id ||
        pendingAction.value.epoch !== session.getEpoch())
    )
      pendingAction.value = null
    if (
      wish.value &&
      !sharedEntry.value &&
      !publicSnapshot.value &&
      (snapshotOwner.value !== (user.user?.id || '') || snapshotEpoch.value !== session.getEpoch())
    ) {
      generation++
      writeGeneration++
      pendingAction.value = null
      clearProjection()
      writing.value = false
      busy.value = false
      error.value = '会话已变化，请刷新详情。'
    }
  },
  { flush: 'sync' },
)
watch(
  () => session.getEpoch(),
  () => {
    if (visible && !session.getToken()) void load()
  },
)
onLoad((query) => {
  resolvedId.value = ''
  readScrollTop = 0
  reference.value = shareReference(query)
  sharedEntry.value = reference.value !== undefined || query?.shared === '1'
  manage.value = !sharedEntry.value && query?.manage === '1'
  id.value = typeof query?.id === 'string' ? query.id : ''
  commentsRequested.value = query?.section === 'comments'
})
onShow(() => {
  const saved = recovery.get(`wish:${resolvedId.value || id.value}`)
  pendingAction.value = saved?.kind === 'wish' ? saved : null
  void showDetail()
})
onHide(leave)
onUnload(() => {
  actionReturn = null
  leave()
})
onPullDownRefresh(async () => {
  try {
    if (openingAction.value) return
    const section = commentsSection.value
    const refresh = section?.prepareRefresh()
    if (!(await load()) || !refresh) return
    await nextTick()
    // 新挂载的评论区会自行首次读取；复用的组件需要显式刷新列表。
    if (visible && commentsAvailable.value && section === commentsSection.value) await refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>

<template>
  <AppPage responsive-padding hide-entry-guide :hide-entry-prompts="browseOnly">
    <SharedContentNavigation v-if="sharedEntry && !browseOnly" kind="wish" />
    <view class="wish-experience">
      <text v-if="browseOnly" class="content-text notice"
        >点击微信的「前往小程序」后可登录、认证和操作。</text
      >
      <text v-if="config.useMock" class="content-text notice">合成演示 · 详情只读，不发送 API</text>

      <text v-if="busy" class="content-text">加载中…</text>
      <view v-if="currentWish" class="card wish-article">
        <text v-if="currentWish.privacy_review_required" class="content-text">内容暂不可查看</text>
        <template v-else-if="content">
          <view class="article-heading">
            <navigator
              v-if="publicContent?.author?.id && publicContent.author.profile_available !== false"
              class="wish-author"
              hover-class="tap-feedback"
              :url="`/pages/public-profile/index?id=${encodeURIComponent(publicContent.author.id)}`"
            >
              <ProfileAvatar :src="publicContent.author.avatar_url" :size="88" />
              <view class="author-copy"
                ><text class="content-text author-name">{{
                  publicContent.author.nickname || '查看公开主页'
                }}</text>
                <IdentityTags
                  :tags="publicContent.author.identity_tags"
                  :grade-label="publicContent.author.grade_label"
                />
                <text v-if="publicContent.author.display_id" class="content-text author-id"
                  >ID {{ publicContent.author.display_id }}</text
                >
              </view>
              <AppIcon name="chevron" :size="28" />
            </navigator>
            <view v-else-if="publicContent?.author" class="wish-author anonymous-author"
              ><ProfileAvatar :src="publicContent.author.avatar_url" :size="88" /><view
                class="author-copy"
                ><text class="content-text author-name">{{
                  publicContent.author.nickname || publicContent.author.display_id || '匿名同学'
                }}</text
                ><IdentityTags :tags="publicContent.author.identity_tags" /></view
            ></view>
            <view class="wish-status-group">
              <UnverifiedBadge
                v-if="currentWish.author_unverified || publicContent?.author_unverified"
              />
              <text class="content-text wish-status">{{
                currentWish.hidden
                  ? '运营已隐藏'
                  : wishStateLabels[currentWish.current_state] || '未知状态'
              }}</text>
            </view>
          </view>
          <view class="content-text wish-detail-title">{{ article.title || '未命名心愿' }}</view>
          <view v-if="article.body" class="content-text whitespace-pre-wrap break-words">{{
            article.body
          }}</view>
          <DetailTopics :tags="article.tags" :active="linkTags" />
          <WishImages
            v-if="detailImages.length"
            :images="detailImages"
            :wish-id="currentWish.hidden && manage ? undefined : currentWish.id"
          />
          <view v-if="articleMeta.length" class="article-meta">
            <text v-for="(label, index) in articleMeta" :key="index" class="content-text">{{
              label
            }}</text>
          </view>
          <text
            v-if="publicContent?.first_published_at || publicContent?.published_at"
            class="content-text detail-time"
            >发布
            {{
              displayTime(publicContent.first_published_at || publicContent.published_at || '')
            }}</text
          >

          <text v-if="publicNotice" class="content-text">{{ publicNotice }}</text>
          <text v-if="currentWish.expires_at" class="content-text detail-time"
            >截止时间 {{ displayTime(currentWish.expires_at) }}</text
          >
          <view
            v-if="
              supportState ||
              stats.applications !== undefined ||
              stats.comments !== undefined ||
              stats.views !== undefined
            "
            class="detail-statistics"
          >
            <ContentStats
              :comments="stats.comments"
              :applications="stats.applications"
              :views="stats.views"
              detail
            >
              <WishSupportButton
                v-if="supportState"
                :wish-id="currentWish.id"
                :count="supportState.support_count"
                :supported="supportState.supported"
                :browse-only="browseOnly"
                :refresh-target="refreshInteractionTarget"
                detail
              />
            </ContentStats>
          </view>
          <view
            v-if="
              publicActionsAvailable ||
              sharedActions ||
              applicationInProgress ||
              showOwnerApplications
            "
            class="article-actions"
          >
            <FavoriteButton
              v-if="publicActionsAvailable"
              kind="wish"
              :target-id="currentWish.id"
              :favorited="favorited"
              :browse-only="browseOnly"
              :refresh-target="refreshInteractionTarget"
            />
            <button
              v-if="sharedActions"
              :disabled="busy || openingAction || applicationInProgress"
              class="primary-button"
              :loading="isPageActionPending('wish-detail-apply')"
              @click="runPageAction(() => openSharedAction('apply'), 'wish-detail-apply')"
            >
              {{ applicationInProgress ? '申请中' : '我来应愿' }}
            </button>
            <button
              v-if="applicationInProgress"
              class="primary-button"
              :disabled="busy || openingAction"
              :loading="isPageActionPending('wish-detail-progress')"
              @click="runPageAction(() => openSharedAction('progress'), 'wish-detail-progress')"
            >
              查看应愿进度
            </button>
            <navigator
              v-if="showOwnerApplications"
              class="primary-button apply-entry"
              :url="`/pages/applications/index?wishId=${encodeURIComponent(currentWish.id)}`"
              >查看应愿申请</navigator
            >
          </view>
          <view v-if="applicationNeedsOwnerVerification" class="ui-copy">
            <navigator v-if="isOwner && !browseOnly" url="/pages/verification/index" class="ui-link"
              >完成学生认证后可接受应愿</navigator
            >
            <text v-else>发布者完成学生认证后可接受应愿。</text>
          </view>
          <view
            v-if="publicActionsAvailable || commentsAvailable || showMore"
            class="article-secondary"
          >
            <button
              v-if="publicActionsAvailable"
              class="text-action"
              :aria-expanded="shareOpen"
              :disabled="busy || openingAction"
              :loading="isPageActionPending('wish-detail-share')"
              @click="runPageAction(() => openSharedAction('share'), 'wish-detail-share')"
            >
              分享心愿
            </button>
            <button
              v-if="commentsAvailable"
              class="text-action"
              :loading="isPageActionPending('wish-open-comments')"
              @click="runPageAction(openComments, 'wish-open-comments')"
            >
              查看评论
            </button>
            <button
              v-if="showMore"
              class="text-action"
              aria-label="更多心愿操作"
              :aria-expanded="menuOpen"
              :disabled="busy || openingAction"
              @click="menuOpen = !menuOpen"
            >
              更多操作
            </button>
          </view>
          <ShareActions v-if="shareOpen && shareTarget" kind="wish" :content="shareTarget" />
          <view v-if="menuOpen && moderationAvailable" class="detail-menu">
            <button
              class="content-action"
              :disabled="busy || openingAction"
              :aria-pressed="contentHidden"
              :loading="isPageActionPending('wish-hide-content')"
              @click="runPageAction(toggleContentVisibility, 'wish-hide-content')"
            >
              {{ contentHidden ? '恢复显示此内容' : '不看此内容' }}
            </button>
            <button
              :loading="isPageActionPending('wish-menu-report')"
              :disabled="openingAction"
              @click="runPageAction(() => openSharedAction('report'), 'wish-menu-report')"
            >
              举报
            </button>
            <button
              v-if="publicContent?.author"
              :loading="isPageActionPending('wish-menu-block')"
              :disabled="openingAction"
              @click="runPageAction(() => openSharedAction('block'), 'wish-menu-block')"
            >
              屏蔽此用户
            </button>
          </view>
        </template>
        <text v-else class="content-text">当前没有可展示的正文。</text>
        <button v-if="!content && canManage" class="text-action" @click="menuOpen = !menuOpen">
          更多操作
        </button>
        <template v-if="!currentWish.privacy_review_required && currentWish.own_content">
          <text v-if="currentWish.review_result?.decision === 'rejected'" class="ui-copy"
            >你发布的内容含有违规信息</text
          >
        </template>
      </view>
      <view v-if="menuOpen && currentWish && canManage" class="card detail-actions">
        <view
          v-if="editable"
          role="button"
          @click="
            runPageAction(() =>
              openMainPage(`/pages/wishes/index?own=1&edit=${encodeURIComponent(resolvedId)}`),
            )
          "
          >编辑心愿</view
        >
        <button
          v-if="allowed('withdraw')"
          :disabled="writing || busy"
          :loading="isPageActionPending('pages-wish-detail-index-button-2')"
          @click="runPageAction(() => act('withdraw'), 'pages-wish-detail-index-button-2')"
        >
          撤下心愿
        </button>
        <button
          v-if="allowed('complete')"
          :disabled="writing || busy"
          :loading="isPageActionPending('pages-wish-detail-index-button-3')"
          @click="runPageAction(() => act('complete'), 'pages-wish-detail-index-button-3')"
        >
          确认实现
        </button>
        <template v-if="allowed('rollback')">
          <button
            v-if="currentWish.current_state === 'realized'"
            :disabled="writing || busy"
            :loading="isPageActionPending('pages-wish-detail-index-button-4')"
            @click="
              runPageAction(() => act('rollback', 'matching'), 'pages-wish-detail-index-button-4')
            "
          >
            回退为应愿中（保留原应愿人）
          </button>
          <template v-if="currentWish.current_state === 'matching'">
            <view class="mt-3">
              <text class="content-text">回退时刷新有效期（需重新审核）</text>
              <switch
                :checked="refreshExpiry"
                :disabled="writing || busy"
                @change="runPageAction(() => selectRefreshExpiry($event))"
              />
            </view>
            <button
              :disabled="writing || busy"
              :loading="isPageActionPending('pages-wish-detail-index-button-5')"
              @click="
                runPageAction(
                  () => act('rollback', 'published'),
                  'pages-wish-detail-index-button-5',
                )
              "
            >
              回退并解除当前匹配
            </button>
          </template>
        </template>
        <button
          v-if="allowed('exception-exit')"
          :disabled="writing || busy"
          :loading="isPageActionPending('pages-wish-detail-index-button-6')"
          @click="runPageAction(() => act('exception-exit'), 'pages-wish-detail-index-button-6')"
        >
          异常退出
        </button>
      </view>
      <navigator
        v-if="
          currentWish && ['matching', 'realized', 'fulfilled'].includes(currentWish.current_state)
        "
        url="/pages/inbox/index?view=conversations"
        >查看聊天会话</navigator
      >
      <navigator
        v-if="
          currentWish?.own_content &&
          !currentWish.privacy_review_required &&
          ['realized', 'fulfilled'].includes(currentWish.current_state) &&
          !config.useMock
        "
        :url="`/pages/story-editor/index?wishId=${encodeURIComponent(currentWish.id)}`"
        >管理我的还愿故事</navigator
      >
      <view v-if="commentsAvailable && currentWish" id="wish-comments" class="wish-comment-section">
        <WishComments
          ref="commentsSection"
          :key="currentWish.id"
          :wish-id="currentWish.id"
          :version="currentWish.version"
          :content-version="currentWish.content_version ?? publicContent?.content_version"
          :comments-epoch="currentWish.comments_epoch ?? publicContent?.comments_epoch"
          :comments-open="currentWish.comments_open ?? publicContent?.comments_open"
          :can-create-comment="canCreateComment"
          :requires-verification="publishingPolicy.requiresVerification('comment')"
          :owner="isOwner"
          :browse-only="browseOnly"
          :refresh-target="refreshInteractionTarget"
          @refresh="load"
        />
      </view>
      <AppNotice :message="notice" kind="info" />
      <AppNotice :message="actionError" kind="error" />
      <text v-if="unavailable && !pendingAction" class="content-text notice">内容暂时不可见。</text>
      <AppNotice v-else :message="error" :kind="pendingAction ? 'uncertain' : 'error'" />
      <button
        v-if="pendingAction"
        :disabled="writing || busy"
        class="ui-button"
        :loading="isPageActionPending('wish-detail-retry')"
        @click="runPageAction(retryAction, 'wish-detail-retry')"
      >
        使用原请求重试
      </button>
      <text v-if="pendingAction" class="content-text"
        >待确认请求保留在当前会话内存中，退出登录或关闭小程序后请先核对心愿状态。</text
      >
    </view>
  </AppPage>
</template>

<style scoped>
.content-text {
  margin: 0;
}
.wish-experience {
  margin: 0;
}
.wish-experience .card {
  margin-top: 0;
  padding: 32rpx;
  margin-bottom: 24rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 32rpx;
}
.article-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24rpx;
}
.wish-author {
  margin: 0;
  color: var(--theme-ink);
  line-height: 1.6;
  display: flex;
  align-items: center;
  gap: 24rpx;
  min-width: 0;
}
.author-copy {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  min-width: 0;
}
.author-name {
  font-size: 28rpx;
  font-weight: 600;
}
.author-id {
  font-size: 22rpx;
  color: var(--theme-muted);
  overflow-wrap: anywhere;
}
.wish-author :deep(.identity-tags) {
  gap: 8rpx;
  margin: 0;
  font-size: 24rpx;
}
.wish-author :deep(.identity-tags text) {
  margin: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
}
.wish-status-group {
  display: flex;
  flex-shrink: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8rpx;
}
.wish-status {
  flex-shrink: 0;
  margin: 0;
  padding: 6rpx 16rpx;
  border-radius: 12rpx;
  background: var(--theme-peach);
  color: var(--theme-brand);
  font-size: 22rpx;
}
.wish-detail-title {
  display: block;
  margin: 32rpx 0;
  font-size: 44rpx;
  font-weight: 700;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.whitespace-pre-wrap {
  display: block;
  font-size: 28rpx;
  line-height: 1.8;
  margin: 0 0 24rpx;
}
.article-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8rpx 20rpx;
  color: var(--theme-muted);
  font-size: 24rpx;
  margin-top: 24rpx;
}
.article-meta + .detail-time {
  margin-top: 20rpx;
}
.detail-time {
  display: block;
  margin: 12rpx 0 0;
  font-size: 24rpx;
  color: var(--theme-muted);
  line-height: 1.6;
}
.detail-statistics {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16rpx 24rpx;
  margin-top: 32rpx;
  padding-top: 24rpx;
  border-top: 1rpx solid var(--theme-line);
}
.article-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 24rpx;
  margin-top: 32rpx;
}
.article-actions > :deep(*) {
  min-width: 144rpx;
}
.article-actions :deep(.favorite-control) {
  flex: 1;
}
.article-actions :deep(.favorite-button),
.article-actions .primary-button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  width: 100%;
  margin: 0;
  min-height: 88rpx;
  box-sizing: border-box;
  padding: 20rpx 24rpx;
  border: 0;
  border-radius: 24rpx;
  font-size: 28rpx;
  line-height: 1.5;
}
.article-actions :deep(.favorite-button) {
  background: var(--theme-peach);
  color: var(--theme-brand);
}
.article-actions .primary-button {
  background: var(--theme-brand);
  color: var(--theme-surface);
}
.article-secondary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 20rpx;
  margin-top: 20rpx;
}
.text-action,
.detail-menu button {
  display: inline-flex;
  align-items: center;
  margin: 0;
  padding: 12rpx 0;
  min-height: 56rpx;
  border: 0;
  border-radius: 0;
  background: transparent;
  font-size: 24rpx;
  line-height: 1.5;
  color: var(--theme-brand);
}
.text-action::after,
.detail-menu button::after {
  border: 0;
}
.detail-menu {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx 24rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid var(--theme-line);
}
.detail-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20rpx;
}
.detail-actions button {
  margin: 0;
  flex: 1;
}
.wish-comment-section {
  margin-top: 24rpx;
}
.wish-comment-section :deep(.wish-comments) {
  padding: 32rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 32rpx;
}
.wish-comment-section :deep(.section-title) {
  font-size: 32rpx;
  font-weight: 600;
}
.wish-comment-section :deep(.comment-title button),
.wish-comment-section :deep(.own-actions button) {
  background: transparent;
  padding: 8rpx 0;
  min-height: 48rpx;
  border: 0;
  border-radius: 0;
  font-size: 24rpx;
  color: var(--theme-brand);
}
.wish-comment-section :deep(.own-comment) {
  background: var(--theme-canvas);
}
.wish-comment-section :deep(.own-toggle) {
  margin: 0;
  padding: 12rpx 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  font-size: 24rpx;
  color: var(--theme-brand);
  text-align: left;
}
.wish-comment-section :deep(.own-toggle::after) {
  border: 0;
}
</style>

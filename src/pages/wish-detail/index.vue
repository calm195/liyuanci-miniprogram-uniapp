<script setup lang="ts">
import { shareDate } from '@/utils/share-content'
import SharedByline from '@/components/SharedByline.vue'
import SharedReadState from '@/components/SharedReadState.vue'
import AutomaticRead from '@/components/AutomaticRead.vue'
import TaskBoxArticle from '@/components/TaskBoxArticle.vue'
import type { BoxEvent, BoxProgress } from '@/types/task-box'
import TaskBoxPanel from '@/components/TaskBoxPanel.vue'
import DetailTopics from '@/components/DetailTopics.vue'
import { articleTopics } from '@/utils/hashtags'
import { useLogin } from '@/composables/use-login'
const { requestLogin } = useLogin()
import { openMainPage } from '@/utils/navigation'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import WishActionPanel from '@/components/WishActionPanel.vue'
import ShareActions from '@/components/ShareActions.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppPage from '@/components/AppPage.vue'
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
import { computed, getCurrentInstance, nextTick, ref, watch } from 'vue'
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
import { reviewLabel, wishContentNotice } from '@/utils/wish'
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
const taskBoxId = computed(
  () =>
    publicContent.value?.task_box_event_id ||
    currentWish.value?.task_box_event_id ||
    currentWish.value?.own_content?.task_box_event_id ||
    '',
)
const isBox = computed(() => !!taskBoxId.value || content.value?.category === 'task_box')
const boxOpened = computed(() =>
  ['open', 'closed'].includes(
    publicContent.value?.task_box_phase ?? currentWish.value?.task_box_phase ?? '',
  ),
)
const taskFocus = ref('')
const taskReplyFocus = ref('')
const submissionFocus = ref('')
const instance = getCurrentInstance()
type TaskNotificationChannel = { emit: (event: string, id: string) => void }
let notificationChannel: TaskNotificationChannel | undefined
function taskLocated(task: string) {
  if (!visible || task !== taskFocus.value || !taskBoxId.value || !isOwner.value || !user.validated)
    return
  notificationChannel?.emit('taskBoxViewed', task)
  notificationChannel = undefined
}
const submitTask = ref(false)
const taskPicking = ref(false)
const taskPanel = ref<{
  refresh: () => Promise<void>
  settled: boolean
  event?: BoxEvent
  summary?: BoxProgress
  scrollToCards: () => void
} | null>(null)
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
    !isBox.value &&
    !isOwner.value &&
    !applicationNeedsOwnerVerification.value,
)
const applicationInProgress = computed(
  () =>
    !isBox.value &&
    (viewer.value?.application_in_progress ?? currentWish.value?.application_in_progress === true),
)
const moderationAvailable = computed(
  () => !config.useMock && !!publicContent.value && !isOwner.value,
)
const editCommentId = ref('')
const commentsRequested = ref(false)
const commentsSection = ref<{ prepareRefresh: () => () => Promise<void> } | null>(null)
const commentsAvailable = computed(
  () => !config.useMock && publicAvailable.value && (!isBox.value || boxOpened.value),
)
const commentsPositionReady = computed(
  () => commentsAvailable.value && (!isBox.value || taskPanel.value?.settled === true),
)
const canCreateComment = computed(() =>
  publishingPolicy.current
    ? (viewer.value?.allowed_actions ?? currentWish.value?.allowed_actions)?.includes(
        'wishCommentCreate',
      ) === true
    : undefined,
)
async function openComments() {
  if (!visible || busy.value || !commentsPositionReady.value) return
  const current = generation
  await nextTick()
  if (!visible || current !== generation || !commentsPositionReady.value) return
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
watch([commentsPositionReady, busy], () => {
  if (!commentsRequested.value || !commentsPositionReady.value || busy.value) return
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
  cover: shareImage,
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
    !isBox.value &&
    isOwner.value &&
    !applicationNeedsOwnerVerification.value &&
    !currentWish.value?.privacy_review_required,
)
const showMore = computed(() => moderationAvailable.value || canManage.value)
function closeActions() {
  shareOpen.value = false
  menuOpen.value = false
}
function toggleMoreActions() {
  shareOpen.value = false
  menuOpen.value = !menuOpen.value
}
const articleMeta = computed(() => {
  const value = content.value
  const reward =
    !isBox.value && value?.reward_method
      ? value.reward_text?.trim() ||
        rewards.find((item) => item.value === value.reward_method)?.label
      : ''
  return [
    isBox.value
      ? (value?.task_box_category || currentWish.value?.task_box_category || '任务盒') +
        ' · 永久有效'
      : categories.find((item) => item.value === value?.category)?.label,
    campuses.find((item) => item.value === value?.campus)?.label,
    reward ? `报答：${reward}` : '',
  ].filter(Boolean)
})
const stats = computed(() => ({
  applications: isBox.value
    ? undefined
    : (publicContent.value?.application_count ?? currentWish.value?.application_count),
  comments:
    isBox.value && !boxOpened.value
      ? undefined
      : (publicContent.value?.comment_count ?? currentWish.value?.comment_count),
  views: publicContent.value?.view_count ?? currentWish.value?.view_count,
}))

function clearProjection() {
  taskPicking.value = false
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
function accessRevoked(failure: unknown) {
  return failure instanceof RequestError && [401, 403, 404, 410].includes(failure.statusCode)
}
function failRead(targetId: string, failure: unknown) {
  clearProjection()
  shareOpen.value = false
  const revoked = accessRevoked(failure)
  if (revoked) discardComments(targetId)
  unavailable.value = revoked || !(failure instanceof RequestError)
  error.value = unavailable.value ? '内容暂时不可见。' : '详情读取失败。'
}
async function load(countRefresh = false, recheckPublic = false) {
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
    const published =
      result.current_state === 'published' && !result.privacy_review_required && !result.hidden
    let projection = published ? result.public : undefined
    // 分享复核失效后，原生卡片也只允许使用刚刚复核过的公开内容。
    if (recheckPublic && !sharedEntry.value && !config.useMock) {
      const fresh = await getPublicWish(targetId)
      if (!isCurrent()) return
      if (
        fresh?.id !== targetId ||
        fresh.current_state !== 'published' ||
        fresh.hidden ||
        fresh.privacy_review_required ||
        !fresh.public
      )
        throw new Error('分享内容不可用')
      projection = published && (result.public || result.own_content) ? fresh.public : undefined
    } else if (
      !config.useMock &&
      !projection &&
      !sharedEntry.value &&
      result.own_content &&
      published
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
            if (accessRevoked(failure)) throw failure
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
    taskPicking.value = false
    if (scoped && owner && user.validated && owner === user.user?.id)
      saveSharedViewer(scoped, owner, epoch)
    publicShare.value = projection ?? null
    if (!projection) discardComments(targetId)
    publicSnapshot.value = projection ? publicResult(result, projection) : null
    wish.value = sharedEntry.value ? publicSnapshot.value : result
    snapshotEpoch.value = epoch
    snapshotOwner.value = owner || ''
    if (!countRefresh && !config.useMock && projection) void recordView(targetId)
    return true
  } catch (failure) {
    if (!isCurrent()) return
    failRead(targetId, failure)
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
  const startEpoch = session.getEpoch()
  const startOwner = user.user?.id
  const startVersion = publicContent.value?.content_version
  const active = () =>
    visible &&
    current === generation &&
    currentWish.value?.id === target &&
    (action !== 'share' ||
      (startEpoch === session.getEpoch() && (!startOwner || startOwner === user.user?.id)))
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
        const owner = user.user?.id
        const epoch = session.getEpoch()
        if (
          !(await load()) ||
          !visible ||
          currentWish.value?.id !== target ||
          epoch !== session.getEpoch() ||
          owner !== user.user?.id
        )
          return
        if (action === 'share' && startVersion !== publicContent.value?.content_version) {
          actionError.value = '该心愿状态已变化，请重新核对。'
          return
        }
        await openSharedAction(action)
      })
      return
    }
    if (!user.validated || !user.user) throw new Error('资格读取失败')
    if (action !== 'share' && user.user.verification !== 'verified') {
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
      if (account.penalty_notice) {
        actionError.value = '当前账号暂时无法分享这条内容。'
        return
      }
      let latest: WishResult
      try {
        latest = await getPublicWish(target)
      } catch (failure) {
        if (!accessRevoked(failure)) throw failure
        // 公开读取已明确撤权，不能再用作者或参与者的会话投影恢复旧卡片。
        if (active()) failRead(target, failure)
        return
      }
      if (!active() || epoch !== session.getEpoch() || account.id !== user.user?.id) return
      if (
        latest?.id !== target ||
        latest.current_state !== 'published' ||
        latest.privacy_review_required ||
        latest.hidden ||
        latest.public?.id !== target ||
        !isPublicContent(latest.public) ||
        latest.public.content_version !== publicContent.value?.content_version ||
        latest.public.task_box_phase !== publicContent.value?.task_box_phase ||
        latest.public.task_box_opens_at !== publicContent.value?.task_box_opens_at ||
        !shareTarget.value
      ) {
        await load(true, true)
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
      actionError.value = '该心愿当前不可操作。'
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
      if (visible) actionError.value = '该心愿当前不可操作。'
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
    withdraw: isBox.value
      ? '撤下后整盒心愿、任务、回复和反馈均将停止展示，且不再接收任务。是否继续？'
      : '撤下后将不再公开，旧申请会失效。是否继续？',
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
      } else error.value = '操作未完成，请核实当前资格和心愿后重试。'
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
  () => user.user?.penalty_notice,
  (penalty) => {
    if (penalty) shareOpen.value = false
  },
  { flush: 'sync' },
)
watch(
  [() => user.user?.id, () => session.getEpoch()],
  () => {
    menuOpen.value = false
    shareOpen.value = false
    sharedViewer.value = null
    taskPicking.value = false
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
      error.value = '会话已变化。'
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
  editCommentId.value =
    !sharedEntry.value && typeof query?.editComment === 'string' ? query.editComment : ''
  // 分享只带公开心愿。任务和回复定位仅由历史、提醒或普通入口指定。
  taskFocus.value =
    !sharedEntry.value && typeof query?.task === 'string' && /^[a-z0-9_-]+$/i.test(query.task)
      ? query.task
      : ''
  submissionFocus.value =
    !sharedEntry.value &&
    !taskFocus.value &&
    typeof query?.submission === 'string' &&
    /^[a-z0-9_-]+$/i.test(query.submission)
      ? query.submission
      : ''
  taskReplyFocus.value =
    taskFocus.value &&
    typeof query?.taskReply === 'string' &&
    /^[a-z0-9_-]+$/i.test(query.taskReply)
      ? query.taskReply
      : ''
  if (taskFocus.value) {
    const proxy = instance?.proxy as {
      getOpenerEventChannel?: () => TaskNotificationChannel
    } | null
    notificationChannel = proxy?.getOpenerEventChannel?.()
  }
  submitTask.value = !sharedEntry.value && query?.submitTask === '1'
  commentsRequested.value = query?.section === 'comments'
})
onShow(() => {
  if (taskPicking.value) return
  const saved = recovery.get(`wish:${resolvedId.value || id.value}`)
  pendingAction.value = saved?.kind === 'wish' ? saved : null
  void showDetail()
})
onHide(() => {
  if (!taskPicking.value) leave()
})
onUnload(() => {
  if (commentRecovery.drafts) delete commentRecovery.drafts[resolvedId.value || id.value]
  actionReturn = null
  leave()
})
onPullDownRefresh(async () => {
  try {
    if (openingAction.value) return
    const section = commentsSection.value
    const refresh = section?.prepareRefresh()
    if (!(await load())) return
    await taskPanel.value?.refresh()
    if (!refresh) return
    await nextTick()
    // 新挂载的评论区会自行首次读取；复用的组件需要显式刷新列表。
    if (visible && commentsAvailable.value && section === commentsSection.value) await refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>

<template>
  <AppPage
    :share-landing="sharedEntry"
    :box-layout="isBox && publicAvailable"
    responsive-padding
    hide-entry-guide
    :hide-entry-prompts="browseOnly"
  >
    <view class="wish-experience">
      <text v-if="browseOnly" class="content-text notice">点击微信的「前往小程序」继续浏览。</text>
      <text v-if="config.useMock" class="content-text notice">合成演示 · 详情只读，不发送 API</text>

      <SharedReadState
        v-if="sharedEntry && !currentWish && (busy || unavailable || error) && !pendingAction"
        :busy="busy"
        :retryable="!unavailable"
        kind="wish"
        @retry="load()"
      />
      <text v-else-if="busy" class="content-text">加载中…</text>
      <template
        v-if="currentWish && taskBoxId && publicAvailable && publicContent && !config.useMock"
      >
        <TaskBoxArticle
          :key="currentWish.id"
          :post="publicContent"
          :landing="sharedEntry"
          :event="taskPanel?.event?.id === taskBoxId ? taskPanel.event : undefined"
          :summary="taskPanel?.event?.id === taskBoxId ? taskPanel.summary : undefined"
          :owner="isOwner"
          :support="supportState"
          :opened="boxOpened"
          :favorited="favorited"
          :more="showMore"
          :browse-only="browseOnly"
          :busy="busy || openingAction"
          :unverified="currentWish.author_unverified || publicContent.author_unverified"
          :notice="publicNotice"
          :refresh-target="refreshInteractionTarget"
          @share="runPageAction(() => openSharedAction('share'), 'wish-detail-share')"
          @more="toggleMoreActions"
          @cards="taskPanel?.scrollToCards()"
        />
      </template>
      <view
        v-else-if="currentWish"
        class="card wish-article"
        :class="{
          landing: sharedEntry,
          'linked-topics': sharedEntry && linkTags && article.tags.length,
        }"
      >
        <text v-if="currentWish.privacy_review_required" class="content-text">内容暂不可查看</text>
        <template v-else-if="content">
          <SharedByline
            v-if="sharedEntry && !isOwner && publicContent"
            label="校园心愿"
            :avatar="publicContent.author?.avatar_url"
            :date="publicContent.published_at || publicContent.first_published_at"
            :author="publicContent.author?.nickname"
            :unverified="currentWish.author_unverified || publicContent.author_unverified"
          />
          <view v-else class="article-heading">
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
            <view
              v-if="isOwner || currentWish.author_unverified || publicContent?.author_unverified"
              class="wish-status-group"
            >
              <UnverifiedBadge
                v-if="currentWish.author_unverified || publicContent?.author_unverified"
              />
              <text v-if="isOwner" class="content-text wish-status">{{
                currentWish.hidden
                  ? '运营已隐藏'
                  : currentWish.current_state === 'published' && currentWish.public_visible !== true
                    ? currentWish.public_visible === false
                      ? '暂不可见'
                      : '状态待确认'
                    : reviewLabel(
                        currentWish.current_state,
                        currentWish.review_stage,
                        currentWish.task_box_phase ?? currentWish.own_content?.task_box_phase,
                      ) || '未知状态'
              }}</text>
            </view>
          </view>
          <view class="content-text wish-detail-title">{{ article.title || '未命名心愿' }}</view>
          <view v-if="article.body" class="content-text whitespace-pre-wrap break-words">{{
            article.body
          }}</view>
          <DetailTopics
            :tags="article.tags"
            :active="linkTags"
            :article="sharedEntry && linkTags"
          />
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
            v-if="
              (!sharedEntry || isOwner) &&
              (publicContent?.first_published_at || publicContent?.published_at)
            "
            class="content-text detail-time"
            >发布
            {{
              displayTime(publicContent.first_published_at || publicContent.published_at || '')
            }}</text
          >

          <text v-if="publicNotice" class="content-text">{{ publicNotice }}</text>
          <text v-if="!isBox && currentWish.expires_at" class="content-text detail-time">{{
            sharedEntry
              ? shareDate(currentWish.expires_at) + ' 截止'
              : '截止时间 ' + displayTime(currentWish.expires_at)
          }}</text>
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
              :spread="sharedEntry"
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
            v-if="sharedActions || applicationInProgress || showOwnerApplications"
            class="article-actions"
          >
            <view v-if="sharedEntry && publicActionsAvailable" class="paired-favorite">
              <FavoriteButton
                paired
                kind="wish"
                :target-id="currentWish.id"
                :favorited="favorited"
                :browse-only="browseOnly"
                :refresh-target="refreshInteractionTarget"
              />
            </view>
            <button
              v-if="applicationInProgress"
              class="primary-button"
              :disabled="busy || openingAction"
              :loading="isPageActionPending('wish-detail-progress')"
              @click="runPageAction(() => openSharedAction('progress'), 'wish-detail-progress')"
            >
              查看应愿进度
            </button>
            <button
              v-else-if="sharedActions"
              :disabled="busy || openingAction"
              class="primary-button"
              :loading="isPageActionPending('wish-detail-apply')"
              @click="runPageAction(() => openSharedAction('apply'), 'wish-detail-apply')"
            >
              我来应愿
            </button>
            <navigator
              v-else-if="showOwnerApplications"
              class="primary-button apply-entry"
              :url="`/pages/applications/index?wishId=${encodeURIComponent(currentWish.id)}`"
              >查看应愿申请</navigator
            >
          </view>
          <view v-if="!isBox && applicationNeedsOwnerVerification" class="ui-copy">
            <navigator v-if="isOwner && !browseOnly" url="/pages/verification/index" class="ui-link"
              >完成学生认证后可接受应愿</navigator
            >
            <text v-else>发布者完成学生认证后可接受应愿。</text>
          </view>
          <view v-if="showMore || publicActionsAvailable" class="article-tools">
            <view v-if="showMore" class="article-tool">
              <button
                class="text-action"
                :aria-expanded="menuOpen"
                :disabled="busy || openingAction"
                @click="toggleMoreActions"
              >
                <AppIcon v-if="!sharedEntry" name="more" :size="32" /><text>更多操作</text>
              </button>
            </view>
            <template v-if="publicActionsAvailable">
              <view
                v-if="
                  !sharedEntry || !(sharedActions || applicationInProgress || showOwnerApplications)
                "
                class="article-tool"
              >
                <FavoriteButton
                  compact
                  kind="wish"
                  :target-id="currentWish.id"
                  :favorited="favorited"
                  :browse-only="browseOnly"
                  :refresh-target="refreshInteractionTarget"
                />
              </view>
              <view class="article-tool share-tool">
                <button
                  class="text-action share-action"
                  :aria-expanded="shareOpen"
                  :disabled="busy || openingAction"
                  :loading="isPageActionPending('wish-detail-share')"
                  @click="runPageAction(() => openSharedAction('share'), 'wish-detail-share')"
                >
                  <AppIcon name="send" :size="32" /><text>分享心愿</text>
                </button>
              </view>
            </template>
          </view>
        </template>
        <text v-else class="content-text">当前没有可展示的正文。</text>
        <button
          v-if="!content && canManage"
          class="text-action"
          :aria-expanded="menuOpen"
          @click="toggleMoreActions"
        >
          <AppIcon v-if="!sharedEntry" name="more" :size="32" /><text>更多操作</text>
        </button>
        <template v-if="!currentWish.privacy_review_required && currentWish.own_content">
          <text v-if="currentWish.review_result?.decision === 'rejected'" class="ui-copy"
            >你发布的内容含有违规信息</text
          >
        </template>
      </view>
      <ShareActions
        v-if="shareTarget"
        kind="wish"
        :content="shareTarget"
        :open="shareOpen"
        @close="closeActions"
        @invalid="load(true, true)"
        @cover="shareImage = $event"
      />
      <WishActionPanel
        v-if="menuOpen && showMore"
        :sheet="isBox && publicAvailable"
        :busy="writing || openingAction"
        @close="closeActions"
      >
        <template v-if="currentWish && content">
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
      </WishActionPanel>
      <navigator
        v-if="
          !isBox &&
          currentWish &&
          ['matching', 'realized', 'fulfilled'].includes(currentWish.current_state)
        "
        url="/pages/inbox/index?view=conversations"
        >查看聊天会话</navigator
      >
      <navigator
        v-if="
          !isBox &&
          currentWish?.own_content &&
          !currentWish.privacy_review_required &&
          ['realized', 'fulfilled'].includes(currentWish.current_state) &&
          !config.useMock
        "
        :url="`/pages/story-editor/index?wishId=${encodeURIComponent(currentWish.id)}`"
        >管理我的还愿故事</navigator
      >
      <TaskBoxPanel
        v-if="publicAvailable && currentWish && taskBoxId"
        ref="taskPanel"
        :key="currentWish.id"
        :wish-id="currentWish.id"
        :event-id="taskBoxId"
        :title="article.title"
        :owner="isOwner"
        :version="currentWish.version"
        :comments-open="publicContent?.comments_open ?? currentWish.comments_open ?? true"
        :focus="taskFocus"
        :focus-reply="taskReplyFocus"
        :submission="submissionFocus"
        :compose="submitTask"
        :anonymous="browseOnly"
        @located="taskLocated"
        @consumed="submitTask = false"
        @picking="taskPicking = $event"
        @changed="load(true)"
      />
      <view v-if="commentsAvailable && currentWish" id="wish-comments" class="wish-comment-section">
        <WishComments
          ref="commentsSection"
          :key="currentWish.id"
          :task-box="isBox"
          :comment-count="stats.comments"
          :wish-id="currentWish.id"
          :edit-comment="editCommentId"
          :version="currentWish.version"
          :content-version="currentWish.content_version ?? publicContent?.content_version"
          :comments-epoch="currentWish.comments_epoch ?? publicContent?.comments_epoch"
          :comments-open="currentWish.comments_open ?? publicContent?.comments_open"
          :can-create-comment="canCreateComment"
          :requires-verification="publishingPolicy.requiresVerification('comment')"
          :owner="isOwner"
          :browse-only="browseOnly"
          :refresh-target="refreshInteractionTarget"
          @consumed="editCommentId = ''"
          @refresh="load(true)"
        />
      </view>
      <AppNotice :message="notice" kind="info" />
      <AppNotice :message="actionError" kind="error" />
      <text v-if="!sharedEntry && unavailable && !pendingAction" class="content-text notice"
        >内容暂时不可见。</text
      >
      <AppNotice
        v-else-if="!sharedEntry || currentWish || pendingAction"
        :message="error"
        :kind="pendingAction ? 'uncertain' : 'error'"
      />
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
  <AutomaticRead
    :enabled="!!error && !unavailable && !wish"
    :busy="busy || !!pendingAction"
    @read="load()"
  />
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
/* 话题按钮已包含 44px 点击区，避免与上下段落重复留白。 */
.linked-topics .whitespace-pre-wrap {
  margin-bottom: 0;
}
.linked-topics .article-meta {
  margin-top: 0;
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
  margin-top: 32rpx;
}
.article-actions .primary-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  margin: 0;
  min-height: 88rpx;
  box-sizing: border-box;
  padding: 20rpx 24rpx;
  border: 0;
  border-radius: 24rpx;
  font-size: 28rpx;
  line-height: 1.5;
  background: var(--theme-brand);
  color: var(--theme-surface);
}
.article-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 4rpx 8rpx;
  margin-top: 20rpx;
  padding-top: 6rpx;
  border-top: 1rpx solid var(--theme-line);
}
.article-tool {
  display: flex;
  flex: 1 1 180rpx;
  min-width: 0;
  align-items: center;
  justify-content: center;
}
.text-action {
  justify-content: center;
  gap: 8rpx;
  min-width: 44px;
  min-height: 44px;
  width: 100%;
  white-space: normal;
}
.text-action.share-action {
  background: var(--theme-mint);
  border-radius: 20rpx;
  font-weight: 650;
  color: var(--theme-teal);
}
.text-action,
.detail-menu button {
  display: inline-flex;
  align-items: center;
  margin: 0;
  padding: 8rpx 4rpx;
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
.detail-menu button {
  min-height: 56rpx;
  padding: 12rpx 0;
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
.wish-experience .landing {
  padding: 30rpx;
}
.landing .wish-detail-title {
  font-size: 42rpx;
  line-height: 1.45;
  margin: 24rpx 0;
  font-weight: 750;
}
.landing .article-actions {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  margin-top: 10rpx;
}
.landing .article-actions .primary-button,
.paired-favorite {
  flex: 1;
  min-width: 0;
  min-height: 44px;
}
.landing .article-actions .primary-button {
  background: #bd4c34;
  color: #fff;
  font-weight: 650;
}
.landing .article-tools {
  margin-top: 13rpx;
  padding: 0;
  border: 0;
  justify-content: space-between;
}
.landing .article-tool {
  flex: 0 1 auto;
}
.share-tool {
  margin-left: auto;
}
.landing .text-action text {
  margin: 0;
}
.landing .text-action.share-action {
  min-width: 144rpx;
}
.landing .text-action {
  background: transparent;
  color: var(--theme-teal);
  font-weight: 600;
  font-size: 26rpx;
  padding: 0;
}
.landing .detail-statistics {
  display: block;
  margin-top: 23rpx;
  padding-top: 0;
}
.landing .article-actions .primary-button,
.paired-favorite {
  flex-basis: 0;
  box-sizing: border-box;
  width: 0;
}
.landing .article-actions .primary-button {
  padding: 0;
}
</style>

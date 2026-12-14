<script setup lang="ts">
import { editableArticle } from '@/utils/topic-editor'
import EditorHashtagPreview from '@/components/EditorHashtagPreview.vue'
import { restoreFeedHashtagOrigin } from '@/utils/hashtag-navigation'
import { useLogin, useLoginRefresh } from '@/composables/use-login'
import { useContentDraft } from '@/composables/use-content-draft'
import { operationWasNotSent, pendingOperationMessage } from '@/utils/operation-feedback'
import AppPage from '@/components/AppPage.vue'
import AppSheet from '@/components/AppSheet.vue'
import FeedPageHero from '@/components/FeedPageHero.vue'
import WishPreview from '@/components/WishPreview.vue'
import WishImageEditor from '@/components/WishImageEditor.vue'
import WishIdentityEditor from '@/components/WishIdentityEditor.vue'
import StoryWall from '@/components/StoryWall.vue'
import ContentSearchBar from '@/components/ContentSearchBar.vue'
import FeedActions from '@/components/FeedActions.vue'
import FloatingActionButton from '@/components/FloatingActionButton.vue'
import type { ContentSort } from '@/types/content'
import { computed, nextTick, ref, watch } from 'vue'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useWishStore } from '@/stores/wishes'
import { canMeAction, canWishAction } from '@/utils/actions'
import { canManageApplications } from '@/utils/application'
import { useHiddenWishes } from '@/composables/use-hidden-wishes'
import type { WishAction } from '@/utils/actions'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { contentSafetyMessage } from '@/utils/content-safety'
import {
  listWishes,
  createWish,
  updateWish,
  deleteWishDraft,
  submitWishReview,
  publishWish,
  getOwnWish,
  recheckPublicWishCard,
} from '@/api/wishes'
import {
  emptyFeedRound,
  FeedCursorError,
  FeedRecheckError,
  feedCursor,
  recheckFeedRows,
  takeFeedBatch,
} from '@/utils/feed-round'
import { categories, campuses, rewards } from '@/types/wish'
import type { WishInput, WishResult, WishState } from '@/types/wish'
import { emptyWish, validateWish, wishStateLabels, publicWishBody } from '@/utils/wish'
const props = defineProps<{ mainTab?: boolean }>()
const user = useUserStore()
const { requestLogin } = useLogin()
const publishingPolicy = useContentPublishingPolicyStore()
const { hidden } = useHiddenWishes()
const store = useWishStore()
const own = ref(false)
const wall = ref(false)
const storyWall = ref<{ refresh: () => Promise<void>; hide: () => void; show: () => void } | null>(
  null,
)
const requestedEdit = ref('')
const plazaCategory = ref<WishInput['category'] | ''>('')
const myCategory = ref<WishInput['category'] | ''>('')
const plazaCampus = ref<WishInput['campus'] | ''>('')
const myCampus = ref<WishInput['campus'] | ''>('')
const category = computed({
  get: () => (own.value ? myCategory.value : plazaCategory.value),
  set: (value: WishInput['category'] | '') => {
    if (own.value) myCategory.value = value
    else plazaCategory.value = value
  },
})
const campus = computed({
  get: () => (own.value ? myCampus.value : plazaCampus.value),
  set: (value: WishInput['campus'] | '') => {
    if (own.value) myCampus.value = value
    else plazaCampus.value = value
  },
})
const state = ref<WishState | ''>('')
const keyword = ref('')
const sort = ref<ContentSort>('time')
const items = ref<WishResult[]>([])
const cursor = ref<string | null>(null)
const busy = ref(false)
const batchReady = ref(false)
let round = emptyFeedRound<WishResult>()
let scrollTop = 0
const error = ref('')
const editing = ref(false)
const editingId = ref<string>()
const editingWish = ref<WishResult | null>(null)
const confirmDraftReturn = ref(false)
const limitedRevision = computed(() => editingWish.value?.limited_revision === true)
const imageScanStates = computed(() =>
  Object.fromEntries(
    editingWish.value?.images?.map(({ id, scan_state }) => [id, scan_state]) ?? [],
  ),
)
const writing = ref(false)
const pendingWrite = ref<{
  command: (key: string, active: () => boolean) => Promise<unknown>
  key: string
  message: string
  epoch: number
  owner: string
  commitsDraft: boolean
  operation: string
  createsDraft: boolean
  savedDraft?: string
} | null>(null)
const commandLocked = computed(() => writing.value || !!pendingWrite.value)
const showBatchAction = computed(() => !own.value && !config.useMock && batchReady.value)
const listEpoch = ref(-1)
const listOwner = ref('')
let writeGeneration = 0
let openingVerification = false
const canCreate = computed(() =>
  canMeAction(
    user.user,
    user.user?.id || '',
    'postWishes',
    user.validated,
    publishingPolicy.requiresVerification('wish'),
  ),
)
const showComposeAction = computed(
  () => config.useMock || (config.wishWritesReady && canCreate.value) || !user.isLoggedIn,
)
const wishNeedsVerification = computed(
  () =>
    user.validated &&
    !!user.user &&
    !user.user.penalty_notice &&
    user.user.verification !== 'verified' &&
    publishingPolicy.requiresVerification('wish'),
)
function openPublishingVerification() {
  if (!wishNeedsVerification.value || openingVerification || writing.value) return
  openingVerification = true
  uni.navigateTo({
    url: '/pages/verification/index',
    fail: () => {
      openingVerification = false
      error.value = '无法打开学生认证，请重试。'
    },
  })
}
function allowed(wish: WishResult, action: WishAction) {
  return (
    own.value &&
    listEpoch.value === session.getEpoch() &&
    listOwner.value === user.user?.id &&
    items.value.includes(wish) &&
    canWishAction(
      user.user,
      user.validated,
      wish,
      wish.id,
      action,
      publishingPolicy.requiresVerification('wish'),
    )
  )
}
const form = ref(emptyWish())
function serializeDraft({ image_ids, ...fields }: WishInput) {
  return JSON.stringify({ ...fields, image_ids: image_ids ?? [] })
}
const emptyForm = serializeDraft(emptyWish())
const localDraft = useContentDraft(
  'wish',
  () => (user.validated ? user.user?.id || '' : ''),
  () => form.value,
  serializeDraft,
)
const draftMessage = localDraft.message
const identityEditor = ref<{
  prepare: () => Partial<WishInput>
  refresh: () => Promise<void>
} | null>(null)
const topicEditor = ref<{ finish: () => boolean } | null>(null)
const imagesBusy = ref(false)
const imagesPicking = ref(false)
let pickerHid = false
let generation = 0
const visible = ref(false)
let composeRequested = false
let entryGeneration = 0
const rows = computed(() => {
  if (
    !config.useMock &&
    (listEpoch.value !== session.getEpoch() || (own.value && listOwner.value !== user.user?.id))
  )
    return []
  const list = config.useMock ? store.demoWishes : items.value
  return list.filter((wish) => {
    if (!own.value && (!publicWishBody(wish) || hidden.value.has(wish.id))) return false
    const content = own.value ? wish.own_content : wish.public
    return (
      (!category.value || content?.category === category.value) &&
      (!campus.value || content?.campus === campus.value) &&
      (!own.value || !state.value || wish.current_state === state.value)
    )
  })
})
const cursorInvalid = ref(false)
const retryBatchRead = ref<'first' | 'recheck' | null>(null)
let plazaItems: WishResult[] = []

function clearRound() {
  round = emptyFeedRound()
  batchReady.value = false
  cursorInvalid.value = false
  retryBatchRead.value = null
  plazaItems = []
  scrollTop = 0
}
function matchesWish(wish: WishResult) {
  const content = wish.public
  if (!content || !publicWishBody(wish) || hidden.value.has(wish.id)) return false
  if (category.value && content.category !== category.value) return false
  if (campus.value && content.campus !== campus.value) return false
  const query = keyword.value.trim().toLocaleLowerCase()
  return (
    !query ||
    [content.title, content.body].some((value) => value?.toLocaleLowerCase().includes(query))
  )
}
async function recheckWish(wish: WishResult) {
  try {
    const current = await recheckPublicWishCard(wish.id)
    return matchesWish(current) ? current : undefined
  } catch (failure) {
    if (failure instanceof RequestError && [404, 410].includes(failure.statusCode)) return
    throw failure
  }
}
async function loadBatch(change: 'first' | 'append' | 'replace' | 'recheck') {
  if (!visible.value || busy.value || own.value || wall.value) return
  const current = ++generation
  const epoch = session.getEpoch()
  const active = () =>
    visible.value &&
    generation === current &&
    epoch === session.getEpoch() &&
    !own.value &&
    !wall.value
  const previous = change === 'first' ? emptyFeedRound<WishResult>() : round
  busy.value = true
  retryBatchRead.value = null
  error.value = ''
  try {
    if (change === 'recheck') {
      const updated = await recheckFeedRows(items.value, recheckWish, active)
      if (active()) {
        items.value = updated.rows
        if (updated.failed) {
          retryBatchRead.value = 'recheck'
          error.value = '部分内容暂未核对，请重试。'
        }
      }
      return
    }
    const result = await takeFeedBatch(
      previous,
      20,
      (cursor) =>
        listWishes(
          false,
          {
            ...(cursor ? { cursor } : {}),
            keyword: keyword.value,
            sort: sort.value,
            limit: 20,
            ...(category.value ? { category: category.value } : {}),
            ...(campus.value ? { campus: campus.value } : {}),
          },
          // 登录失效时由页面丢弃旧轮次，使用游客身份重新请求首批。
          false,
        ),
      matchesWish,
      recheckWish,
      active,
      change === 'replace',
    )
    if (!result || !active()) return
    round = result.round
    cursor.value = feedCursor(round)
    cursorInvalid.value = false
    if (result.items.length || change !== 'append') {
      items.value = change === 'append' ? [...items.value, ...result.items] : result.items
      if (change !== 'append') {
        scrollTop = 0
        uni.pageScrollTo({ scrollTop: 0, duration: 0 })
      }
    }
    listEpoch.value = epoch
    listOwner.value = ''
    batchReady.value = true
  } catch (failure) {
    if (!active()) return
    if (failure instanceof FeedRecheckError) {
      round.remainder = failure.rows
      cursor.value = feedCursor(round)
    }
    if (
      failure instanceof FeedCursorError ||
      (change !== 'first' &&
        failure instanceof RequestError &&
        [400, 409].includes(failure.statusCode))
    ) {
      cursorInvalid.value = true
      error.value = '分页已变化，请再次点击换一批。'
    } else {
      if (change === 'first') retryBatchRead.value = 'first'
      error.value = '加载失败，请重试。'
    }
  } finally {
    if (current === generation) busy.value = false
  }
}
async function nextBatch() {
  if (busy.value || commandLocked.value || editing.value || wall.value || !showBatchAction.value)
    return
  await loadBatch(cursor.value && !cursorInvalid.value ? 'replace' : 'first')
}
async function load(more = false) {
  if (!config.useMock && !own.value) return loadBatch(more ? 'append' : 'first')
  const current = ++generation
  const epoch = session.getEpoch()
  error.value = ''
  if (!more) cursor.value = null
  if (config.useMock) return
  if (own.value && !user.isLoggedIn) {
    error.value = '请先登录'
    return
  }
  busy.value = true
  try {
    const page = await listWishes(own.value, {
      ...(!own.value ? { keyword: keyword.value, sort: sort.value } : {}),
      ...(category.value ? { category: category.value } : {}),
      ...(campus.value ? { campus: campus.value } : {}),
      ...(own.value && state.value ? { state: state.value } : {}),
      ...(more && cursor.value ? { cursor: cursor.value } : {}),
    })
    if (!visible.value || current !== generation || epoch !== session.getEpoch()) return
    items.value = [
      ...(more ? items.value : []),
      ...page.items.filter((item) => !more || !items.value.some((old) => old.id === item.id)),
    ]
    cursor.value = page.next_cursor
    listEpoch.value = epoch
    listOwner.value = own.value ? user.user?.id || '' : ''
  } catch {
    if (visible.value && current === generation && epoch === session.getEpoch()) {
      items.value = []
      cursor.value = null
      error.value = '加载失败，请重试'
    }
  } finally {
    if (current === generation) busy.value = false
  }
}
async function search(value: string, order: ContentSort) {
  if (own.value || wall.value || commandLocked.value) return
  keyword.value = value
  sort.value = order
  resetList(true)
  await load()
}
function resetList(resetRound: boolean) {
  generation++
  busy.value = false
  items.value = []
  cursor.value = null
  if (resetRound) clearRound()
}
function rememberPlaza() {
  if (!own.value && !wall.value && batchReady.value) plazaItems = items.value
}
function useRememberedPlaza() {
  items.value = plazaItems
  listEpoch.value = session.getEpoch()
  listOwner.value = ''
  cursor.value = feedCursor(round)
}
async function tab(value: boolean, forWall = false) {
  if (commandLocked.value) return
  if (own.value === value && wall.value === forWall) return
  rememberPlaza()
  const savedPosition = scrollTop
  resetList(false)
  own.value = value
  wall.value = forWall
  error.value = ''
  if (forWall) return
  if (!value && !config.useMock && batchReady.value) {
    useRememberedPlaza()
    const activeGeneration = generation + 1
    await loadBatch('recheck')
    if (generation === activeGeneration && visible.value && savedPosition > 0)
      uni.pageScrollTo({ scrollTop: savedPosition, duration: 0 })
    return
  }
  await load()
}
function edit(wish?: WishResult) {
  if (commandLocked.value) return
  if (!config.useMock && !(wish ? allowed(wish, 'putWishesIdContent') : canCreate.value)) {
    error.value = '当前心愿不可编辑，请刷新后查看最新状态。'
    return
  }
  localDraft.pause()
  editing.value = true
  editingWish.value = wish || null
  editingId.value = wish?.id
  form.value = wish?.own_content
    ? {
        ...emptyWish(),
        ...wish.own_content,
        ...editableArticle(
          wish.own_content.title ?? '',
          wish.own_content.body,
          wish.own_content.topics,
          wish.own_content.title_topics,
        ),
        image_ids: [...(wish.own_content.image_ids ?? [])],
        identity_tags:
          wish.own_content.identity_mode === 'semi' ? { ...wish.own_content.identity_tags } : {},
      }
    : emptyWish()
  localDraft.open(wish?.id || '', wish?.version, (draft) => {
    form.value = draft
  })
}

function composeWish() {
  if (commandLocked.value) return
  if (config.useMock || user.isLoggedIn) {
    edit()
    return
  }
  requestLogin(async () => {
    const epoch = session.getEpoch()
    const account = user.user?.id
    const entry = entryGeneration
    await publishingPolicy.refresh()
    if (
      !visible.value ||
      entry !== entryGeneration ||
      epoch !== session.getEpoch() ||
      !account ||
      account !== user.user?.id ||
      !user.validated
    )
      return
    if (config.wishWritesReady && canCreate.value) edit()
  })
}
async function save(submit = false) {
  if (topicEditor.value?.finish() === false) return
  if (imagesBusy.value) {
    error.value = '请等待图片上传完成，或移除失败图片。'
    return
  }
  try {
    const original = limitedRevision.value ? editingWish.value?.own_content : undefined
    const identity = original
      ? {
          identity_mode: original.identity_mode,
          identity_tags: original.identity_tags,
          identity_tags_from_profile: original.identity_tags_from_profile,
          identity_dictionary_version: original.identity_dictionary_version,
          campus: original.campus,
          category: original.category,
          reward_method: original.reward_method || form.value.reward_method,
          reward_text: original.reward_text,
          duration_days: original.duration_days || form.value.duration_days,
        }
      : identityEditor.value?.prepare()
    const input: WishInput = JSON.parse(JSON.stringify({ ...form.value, ...identity }))
    if (!limitedRevision.value && input.identity_mode !== 'semi') {
      input.identity_tags_from_profile = true
      delete input.identity_tags
      delete input.identity_dictionary_version
    }
    error.value = validateWish(input)
    if (error.value) return
    if (!config.useMock) {
      if (!config.wishWritesReady || commandLocked.value) return
      const wish = editingWish.value
      if (wish ? !allowed(wish, 'putWishesIdContent') : !canCreate.value) {
        if (wishNeedsVerification.value) error.value = '请先完成学生认证再保存心愿。'
        return
      }
      if (wish && ['published', 'pending_review', 'ready'].includes(wish.current_state)) {
        const result = await uni.showModal({
          title: '确认修改心愿',
          content: `修改后将下架并重新审核，${wish.application_count ?? 0}条当前应愿申请可能失效。仅补充信息可使用作者补充。`,
          confirmText: '保存修改',
        })
        if (!result.confirm || !allowed(wish, 'putWishesIdContent')) return
      }
      const target = wish ? { ...wish } : null
      let saved: WishResult | undefined
      await write(
        async (key, active) => {
          if (!saved) {
            const result = target
              ? await updateWish(target, input, false, key)
              : await createWish(input, key)
            if (
              !result?.id ||
              (target && result.id !== target.id) ||
              !Number.isSafeInteger(result.version)
            )
              throw new RequestError('草稿回执不完整。', -2)
            saved = result
          }
          if (submit && active()) {
            // 草稿落库后只续办提交。响应丢失时复用同一草稿编号和提交键。
            localDraft.finish()
            if (pendingWrite.value) pendingWrite.value.savedDraft = saved.id
            await submitWishReview(saved, key + '-submit')
          }
        },
        submit ? '已提交，审核通过后自动发布' : '草稿已保存',
        true,
        '保存心愿草稿',
        !target,
      )
      return
    }
    store.save(input, editingId.value)
    localDraft.finish()
    cancelEdit()
    own.value = true
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败'
  }
}
function submitEditor() {
  return save(!config.useMock)
}
async function act(
  wish: WishResult,
  action: 'submit' | 'approve' | 'reject' | 'publish' | 'delete',
) {
  error.value = ''
  try {
    if (!config.useMock) {
      if (
        !config.wishWritesReady ||
        commandLocked.value ||
        action === 'approve' ||
        action === 'reject'
      )
        return
      const operation = {
        submit: 'postWishesIdSubmitReview',
        publish: 'postWishesIdPublish',
        delete: 'deleteWishesIdDraft',
      } as const
      if (!allowed(wish, operation[action])) return
      const target = { ...wish }
      await write(
        (key) =>
          action === 'submit'
            ? submitWishReview(target, key)
            : action === 'publish'
              ? publishWish(target, key)
              : deleteWishDraft(target, key),
        action === 'submit'
          ? '已提交，审核通过后自动发布'
          : action === 'publish'
            ? '发布成功'
            : '草稿已删除',
        false,
        action === 'submit' ? '心愿送审' : action === 'publish' ? '发布心愿' : '删除心愿草稿',
      )
      return
    }
    store.transition(wish.id, action)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '操作失败'
  }
}
// 未确认写入保留原目标、正文和幂等键，只由用户显式重试。
async function write(
  command: (key: string, active: () => boolean) => Promise<unknown>,
  successMessage = '草稿已保存',
  commitsDraft = false,
  operation = '保存心愿',
  createsDraft = false,
) {
  if (commandLocked.value) return
  pendingWrite.value = {
    command,
    key: `wish-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    message: successMessage,
    epoch: session.getEpoch(),
    owner: user.user?.id || '',
    commitsDraft,
    operation,
    createsDraft,
  }
  await retryWrite(true)
}
async function retryWrite(firstAttempt = false) {
  const attempt = pendingWrite.value
  if (
    !visible.value ||
    writing.value ||
    !attempt ||
    attempt.epoch !== session.getEpoch() ||
    attempt.owner !== user.user?.id
  )
    return
  const current = generation
  const epoch = attempt.epoch
  const writeId = ++writeGeneration
  const isCurrent = () =>
    visible.value &&
    current === generation &&
    epoch === session.getEpoch() &&
    writeId === writeGeneration
  writing.value = true
  error.value = ''
  try {
    if (!firstAttempt && attempt.createsDraft && !attempt.savedDraft) {
      // 新建丢回执时没有服务端 ID，且旧键可能已过保留期限。仅核对本人记录。
      const page = await listWishes(true, { limit: 8 })
      if (!isCurrent()) return
      const labels = page.items
        .map((wish) => wish.own_content?.title?.trim())
        .filter(Boolean)
        .join('、')
      const choice = await uni.showModal({
        title: '核对最近的心愿',
        content: labels
          ? `最近记录包括「${labels}」。返回后可查看详情，请先确认是否已有本次心愿。`
          : '最近列表暂无心愿。目前无法确认本次是否已保存，返回时会保留本机草稿。',
        cancelText: '留在此页',
        confirmText: '去我的心愿',
      })
      if (!isCurrent()) return
      if (choice.confirm && localDraft.persist()) {
        pendingWrite.value = null
        cancelEdit()
        own.value = true
        await load()
      } else
        error.value = choice.confirm
          ? '本机草稿保存失败，请继续保留当前编辑。'
          : '本次保存尚无有效回执，当前编辑已保留。'
      return
    }
    await attempt.command(attempt.key, isCurrent)
    if (!isCurrent()) return
    pendingWrite.value = null
    if (attempt.commitsDraft) localDraft.finish()
    uni.$emit?.('app:notice', { message: attempt.message, kind: 'success' })
    cancelEdit()
    own.value = true
    await load()
  } catch (failure) {
    if (!isCurrent()) return
    const status = failure instanceof RequestError ? failure.statusCode || failure.code : 0
    if (!firstAttempt && attempt.createsDraft && !attempt.savedDraft) {
      error.value = '暂时无法核对我的心愿，请稍后再试。当前编辑已保留。'
      return
    }
    if (firstAttempt && !attempt.savedDraft && operationWasNotSent(failure)) {
      pendingWrite.value = null
      error.value = '本次心愿操作未发出，请稍后再试。当前编辑已保留。'
      return
    }
    if (attempt.savedDraft && status >= 400 && status < 500 && ![408, 429].includes(status)) {
      pendingWrite.value = null
      cancelEdit()
      own.value = true
      await load()
      if (visible.value && epoch === session.getEpoch() && writeId === writeGeneration)
        error.value = '草稿已存入草稿箱，请核对状态后重新提交。'
      return
    }
    if (failure instanceof RequestError && failure.error_code === 'VERIFICATION_REQUIRED') {
      if (firstAttempt) pendingWrite.value = null
      await Promise.all([publishingPolicy.refresh(), user.refresh(false, true).catch(() => {})])
      if (isCurrent()) error.value = '请先完成学生认证再提交心愿。'
      return
    }
    if (
      failure instanceof RequestError &&
      ['DICTIONARY_CHANGED', 'MODE_UNAVAILABLE'].includes(failure.error_code ?? '')
    ) {
      pendingWrite.value = null
      error.value = '身份标签已更新，请重新确认标签并保存草稿。'
      await identityEditor.value?.refresh()
      return
    }
    const safetyMessage = contentSafetyMessage(failure)
    if (safetyMessage) {
      pendingWrite.value = null
      error.value = safetyMessage
      return
    }
    if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
      pendingWrite.value = null
      if (editing.value && (status === 400 || status === 422)) {
        error.value = '请核对心愿内容和话题后再保存。'
      } else if (status === 409) {
        const draftId = editingId.value
        await load()
        if (!visible.value || epoch !== session.getEpoch() || writeId !== writeGeneration) return
        const latest = items.value.find((item) => item.id === draftId)
        // 已确认冲突不重放旧命令。本人仍能编辑时沿用输入，下一次保存使用新版本。
        if (editing.value && latest?.own_content && allowed(latest, 'putWishesIdContent'))
          editingWish.value = latest
        else cancelEdit()
        error.value = '心愿状态已变化，已重新读取，请确认后手动操作。'
      } else {
        cancelEdit()
        items.value = []
        cursor.value = null
        error.value = '当前无法完成操作，请刷新资格和心愿状态。'
      }
    } else {
      error.value = pendingOperationMessage(
        failure,
        attempt.savedDraft ? '心愿送审' : attempt.operation,
        attempt.createsDraft && !attempt.savedDraft ? '核对我的心愿' : '核实本次心愿操作',
        attempt.savedDraft ? '心愿已存入草稿箱。' : undefined,
      )
    }
  } finally {
    if (writeId === writeGeneration) writing.value = false
  }
}
function selectFormOption(
  kind: 'category' | 'campus' | 'reward_method',
  event: { detail: { value: string | number } },
) {
  const index = Number(event.detail.value)
  if (kind === 'category' && categories[index]) form.value.category = categories[index].value
  if (kind === 'campus' && campuses[index]) form.value.campus = campuses[index].value
  if (kind === 'reward_method' && rewards[index]) {
    form.value.reward_method = rewards[index].value
    if (form.value.reward_method !== 'custom') delete form.value.reward_text
  }
}
function cancelEdit() {
  confirmDraftReturn.value = false
  localDraft.pause()
  editing.value = false
  editingWish.value = null
  editingId.value = undefined
  form.value = emptyWish()
  imagesBusy.value = false
  imagesPicking.value = false
  pickerHid = false
}
async function returnToPlaza() {
  cancelEdit()
  error.value = ''
  if (own.value || wall.value) {
    await tab(false)
    return
  }
  if (!batchReady.value) await load()
  if (scrollTop > 0) {
    await nextTick()
    if (visible.value && !editing.value && !own.value && !wall.value)
      uni.pageScrollTo({ scrollTop, duration: 0 })
  }
}
function requestDraftReturn() {
  if (!editing.value || editingId.value || commandLocked.value || confirmDraftReturn.value) return
  if (imagesBusy.value || imagesPicking.value) {
    error.value = '请等待图片处理完成，或移除未完成的图片后再返回。'
    return
  }
  if (topicEditor.value?.finish() === false) return
  if (serializeDraft(form.value) === emptyForm && localDraft.discard()) return returnToPlaza()
  confirmDraftReturn.value = true
}
async function finishDraftReturn(saveLocally: boolean) {
  if (!visible.value || !confirmDraftReturn.value || !editing.value || commandLocked.value) return
  if (saveLocally && !localDraft.persist()) {
    confirmDraftReturn.value = false
    error.value = '本机草稿保存失败，请重试或继续编辑。'
    return
  }
  if (saveLocally) uni.$emit?.('app:notice', { message: '心愿草稿已保存到本机。', kind: 'success' })
  else if (!localDraft.discard()) {
    confirmDraftReturn.value = false
    error.value = '本机草稿未删除，请重试或继续编辑。'
    return
  }
  await returnToPlaza()
}
function selectFilter(
  kind: 'category' | 'campus' | 'state',
  event: { detail: { value: string | number } },
) {
  if (commandLocked.value) return
  const index = Number(event.detail.value) - 1
  if (kind === 'category') category.value = categories[index]?.value || ''
  if (kind === 'campus') campus.value = campuses[index]?.value || ''
  if (kind === 'state') state.value = (Object.keys(wishStateLabels)[index] as WishState) || ''
  resetList(!own.value)
  return load()
}
function clearProjection(keepRound = false, keepPlaza = false) {
  localDraft.pause()
  confirmDraftReturn.value = false
  generation++
  writeGeneration++
  writing.value = false
  pendingWrite.value = null
  imagesBusy.value = false
  imagesPicking.value = false
  pickerHid = false
  openingVerification = false
  editingId.value = undefined
  editingWish.value = null
  if (!keepRound) {
    listEpoch.value = -1
    listOwner.value = ''
    items.value = []
    cursor.value = null
    if (!keepPlaza) clearRound()
  }
  busy.value = false
  form.value = emptyWish()
  editing.value = false
}
function leave() {
  if (imagesPicking.value) {
    pickerHid = true
    return
  }
  entryGeneration++
  storyWall.value?.hide()
  visible.value = false
  if (openingVerification) return
  if (pendingWrite.value) {
    items.value = []
    cursor.value = null
    listEpoch.value = -1
    listOwner.value = ''
  } else clearProjection(!own.value && !wall.value, true)
}
// 清除旧账号正文和轮次，公共筛选条件与本人筛选分开保管。
watch(
  [() => user.user?.id, () => session.getEpoch()],
  () => {
    clearProjection()
    myCategory.value = ''
    myCampus.value = ''
    state.value = ''
  },
  { flush: 'sync' },
)
watch(
  () => session.getEpoch(),
  () => {
    if (!config.useMock && visible.value && !session.getToken()) void loadBatch('first')
  },
)
function applyNavigationQuery(query: Record<string, string | undefined>) {
  // 导航参数仅选择视图，发布资格仍由最新账号动作判定。
  const ownView = query.own === '1'
  rememberPlaza()
  resetList(!ownView && 'category' in query)
  own.value = ownView
  wall.value = false
  if ('category' in query)
    category.value = categories.find((item) => item.value === query.category)?.value || ''
  if (ownView) {
    const selectedState = query.state
    state.value =
      typeof selectedState === 'string' &&
      Object.prototype.hasOwnProperty.call(wishStateLabels, selectedState)
        ? (selectedState as WishState)
        : ''
  } else if (batchReady.value) useRememberedPlaza()
  composeRequested = query.compose === '1'
  requestedEdit.value = typeof query.edit === 'string' ? query.edit : ''
}
async function show(query?: Record<string, string | undefined>) {
  if (pickerHid) {
    pickerHid = false
    return
  }
  if (query && Object.keys(query).length) applyNavigationQuery(query)
  visible.value = true
  const entry = ++entryGeneration
  const returningToDraft = openingVerification
  openingVerification = false
  const compose = composeRequested
  composeRequested = false
  if (!config.useMock)
    await Promise.all([publishingPolicy.refresh(), user.refresh(false, true).catch(() => {})])
  if (!visible.value || entry !== entryGeneration) return
  if ((returningToDraft || pendingWrite.value) && editing.value) return
  if (compose) {
    if (config.useMock || (config.wishWritesReady && canCreate.value)) {
      edit()
      return
    }
  }
  if (wall.value) {
    storyWall.value?.show()
    return
  }
  const savedPosition = scrollTop
  const epoch = session.getEpoch()
  const before = rows.value.map((item) => item.id)
  if (!config.useMock && !own.value && batchReady.value) await loadBatch('recheck')
  else await load()
  if (!visible.value || entry !== entryGeneration || epoch !== session.getEpoch()) return
  if (!own.value) {
    const read = generation
    const active = () =>
      visible.value &&
      entry === entryGeneration &&
      read === generation &&
      epoch === session.getEpoch()
    const restored = await restoreFeedHashtagOrigin(
      'wish',
      before,
      rows.value.map((item) => item.id),
      active,
    )
    if (!restored && savedPosition > 0) {
      await nextTick()
      if (active()) uni.pageScrollTo({ scrollTop: savedPosition, duration: 0 })
    }
  }
  if (requestedEdit.value) {
    const editId = requestedEdit.value
    requestedEdit.value = ''
    try {
      const target = await getOwnWish(editId)
      if (!visible.value || entry !== entryGeneration) return
      // 将重新读取的版本写回列表，权限校验使用同一个对象，避免引用失配。
      const index = items.value.findIndex((item) => item.id === target.id)
      if (index < 0) items.value.unshift(target)
      else items.value.splice(index, 1, target)
      edit(target)
    } catch {
      error.value = '当前心愿不可编辑，请下拉更新状态。'
    }
    return
  }
  if (compose && user.isLoggedIn)
    error.value = wishNeedsVerification.value
      ? '请先完成学生认证再许愿。'
      : '当前无法发布心愿，请刷新资格后重试。'
}
async function refresh() {
  try {
    await publishingPolicy.refresh()
    if (wall.value) await storyWall.value?.refresh()
    else if (editing.value || pendingWrite.value) {
      // 编辑期间保留当前目标与草稿，保存仍由原始对象版本保护并发更新。
      if (!config.useMock) await user.refresh(false, true)
    } else await load()
  } finally {
    uni.stopPullDownRefresh()
  }
}
defineExpose({
  show,
  leave,
  refresh,
  rememberScroll: (top: number) => {
    if (visible.value && !editing.value && !own.value && !wall.value) scrollTop = top
  },
})
useLoginRefresh(() => load())
</script>
<template>
  <AppPage
    responsive-padding
    :tab="props.mainTab ? 'pond' : undefined"
    :title="props.mainTab ? '心愿池' : undefined"
    @tab-reselect="requestDraftReturn"
  >
    <FeedPageHero
      :title="
        editing
          ? '写下一份小小期待'
          : wall
            ? '心愿实现的时刻'
            : own
              ? '我的心愿与进展'
              : '让每一份期待有回响'
      "
      :description="
        editing ? '保留真实的期待，说明你希望获得怎样的帮助。' : '投一枚心愿，也做一次别人的锦鲤。'
      "
      illustration="pavilion"
    />
    <text v-if="config.useMock" class="ui-text-reset notice"
      >合成演示 · 仅填写虚构内容，不发送 API</text
    >
    <view v-if="!editing" class="segment-tabs">
      <button
        class="ui-button"
        :class="{ selected: !own && !wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-1')"
        @click="runPageAction(() => tab(false), 'pages-wishes-index-button-1')"
      >
        心愿广场
      </button>
      <button
        class="ui-button"
        :class="{ selected: wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('src-pages-wishes-index.vue-action-2')"
        @click="runPageAction(() => tab(false, true), 'src-pages-wishes-index.vue-action-2')"
      >
        还愿墙
      </button>
      <button
        class="ui-button"
        :class="{ selected: own && !wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-2')"
        @click="runPageAction(() => tab(true), 'pages-wishes-index-button-2')"
      >
        我的心愿
      </button>
    </view>
    <StoryWall v-if="wall" ref="storyWall" />
    <AppNotice :message="!wall ? error : ''" :kind="pendingWrite ? 'uncertain' : 'error'" />
    <button
      v-if="pendingWrite && !wall"
      class="ui-button"
      :disabled="writing"
      :loading="isPageActionPending('wish-write-retry')"
      @click="runPageAction(retryWrite, 'wish-write-retry')"
    >
      {{
        pendingWrite.createsDraft && !pendingWrite.savedDraft
          ? '核对我的心愿'
          : pendingWrite.savedDraft
            ? '核实送审结果'
            : '核实本次心愿操作'
      }}
    </button>
    <view v-if="editing && !wall" class="ui-section wish-editor">
      <text v-if="limitedRevision" class="ui-copy">
        这条心愿已有应愿记录，可修改标题、正文和配图。原应愿继续办理。
      </text>
      <EditorHashtagPreview
        ref="topicEditor"
        v-model:title="form.title"
        v-model:body="form.body"
        v-model:topics="form.topics"
        v-model:title-topics="form.title_topics"
        id-prefix="wish"
        title-label="心愿标题"
        body-label="心愿正文"
        title-placeholder="给心愿起个标题（最多40个字）"
        body-placeholder="写下你的文字心愿（最多 500 个字）"
        :body-limit="500"
        :disabled="commandLocked"
      >
        <picker
          v-if="!limitedRevision"
          class="ui-picker"
          :disabled="commandLocked"
          :range="categories.map((item) => item.label)"
          :value="categories.findIndex((item) => item.value === form.category)"
          @change="runPageAction(() => selectFormOption('category', $event))"
          ><view
            >分类：{{ categories.find((item) => item.value === form.category)?.label }}</view
          ></picker
        >
        <picker
          v-if="!limitedRevision"
          class="ui-picker"
          :disabled="commandLocked"
          :range="campuses.map((item) => item.label)"
          :value="campuses.findIndex((item) => item.value === form.campus)"
          @change="runPageAction(() => selectFormOption('campus', $event))"
          ><view
            >校区：{{ campuses.find((item) => item.value === form.campus)?.label }}</view
          ></picker
        >
      </EditorHashtagPreview>
      <WishImageEditor
        :model-value="form.image_ids ?? []"
        :scan-states="imageScanStates"
        :disabled="commandLocked || wishNeedsVerification"
        @update:model-value="form.image_ids = $event"
        @busy="imagesBusy = $event"
        @picking="imagesPicking = $event"
      />
      <WishIdentityEditor
        v-if="!limitedRevision"
        ref="identityEditor"
        :mode="form.identity_mode ?? 'named'"
        :tags="form.identity_tags ?? {}"
        :disabled="commandLocked"
        :locked="
          !!(
            editingWish?.first_published_at ||
            editingWish?.published_at ||
            editingWish?.current_state === 'published'
          )
        "
        @update:mode="form.identity_mode = $event"
        @update:tags="form.identity_tags = $event"
      />
      <picker
        v-if="!limitedRevision"
        class="ui-picker"
        :disabled="commandLocked"
        :range="rewards.map((item) => item.label)"
        :value="rewards.findIndex((item) => item.value === form.reward_method)"
        @change="runPageAction(() => selectFormOption('reward_method', $event))"
        ><view
          >报答：{{ rewards.find((item) => item.value === form.reward_method)?.label }}</view
        ></picker
      >
      <input
        v-if="!limitedRevision && form.reward_method === 'custom'"
        v-model="form.reward_text"
        class="ui-input"
        :disabled="commandLocked"
        :maxlength="100"
        placeholder="想怎样表达感谢？"
      />
      <view v-if="!limitedRevision" class="duration-options"
        ><button
          v-for="days in [7, 14, 30, 60, 90]"
          :key="days"
          class="ui-button"
          :class="{ selected: form.duration_days === days }"
          :disabled="commandLocked"
          @click="form.duration_days = days"
        >
          {{ days }} 天
        </button></view
      >
      <text v-if="!limitedRevision" class="ui-copy">有效期（1 至 90 天，默认 7 天）</text
      ><input
        v-if="!limitedRevision"
        v-model.number="form.duration_days"
        class="ui-input"
        :disabled="commandLocked"
        placeholder-class="field-placeholder"
        type="number"
      />
      <button
        v-if="wishNeedsVerification"
        class="ui-button"
        :disabled="writing"
        @click="openPublishingVerification"
      >
        完成学生认证后可提交心愿
      </button>
      <button
        v-else
        class="ui-button ui-button-primary"
        :disabled="commandLocked || imagesBusy || (!config.useMock && !config.wishWritesReady)"
        :loading="isPageActionPending('pages-wishes-index-button-3')"
        @click="runPageAction(submitEditor, 'pages-wishes-index-button-3')"
      >
        {{ config.useMock ? '保存合成草稿' : '提交审核' }}</button
      ><button
        v-if="!config.useMock && !wishNeedsVerification"
        class="ui-button"
        :disabled="commandLocked || imagesBusy || !config.wishWritesReady"
        :loading="isPageActionPending('wish-save-cloud-draft')"
        @click="runPageAction(() => save(), 'wish-save-cloud-draft')"
      >
        存入草稿箱
      </button>
      <text v-if="draftMessage" class="ui-meta">{{ draftMessage }}</text>
      <button
        class="ui-button"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-4')"
        @click="runPageAction(() => cancelEdit(), 'pages-wishes-index-button-4')"
      >
        返回
      </button>
    </view>

    <view v-else-if="!wall">
      <ContentSearchBar
        v-if="!own && !config.useMock"
        :keyword="keyword"
        :sort="sort"
        :disabled="busy || commandLocked"
        @search="search"
      />
      <scroll-view class="chip-scroll" scroll-x :show-scrollbar="false">
        <button
          class="ui-button filter-chip"
          :class="{ selected: !category }"
          :disabled="commandLocked"
          :loading="isPageActionPending('pages-wishes-index-button-5')"
          @click="
            runPageAction(
              () => selectFilter('category', { detail: { value: 0 } }),
              'pages-wishes-index-button-5',
            )
          "
        >
          全部
        </button>
        <button
          v-for="(item, index) in categories"
          :key="item.value"
          class="ui-button filter-chip"
          :class="{ selected: category === item.value }"
          :disabled="commandLocked"
          :loading="isPageActionPending('pages-wishes-index-button-6' + ':' + item.value)"
          @click="
            runPageAction(
              () => selectFilter('category', { detail: { value: index + 1 } }),
              'pages-wishes-index-button-6' + ':' + item.value,
            )
          "
        >
          {{ item.label }}
        </button>
      </scroll-view>
      <view class="filter-row">
        <picker
          class="ui-picker"
          :range="['全部校区', ...campuses.map((item) => item.label)]"
          :value="campuses.findIndex((item) => item.value === campus) + 1"
          :disabled="commandLocked"
          @change="runPageAction(() => selectFilter('campus', $event))"
          ><view
            >{{ campuses.find((item) => item.value === campus)?.label || '全部校区' }} ▾</view
          ></picker
        >
        <picker
          v-if="own"
          class="ui-picker"
          :range="['全部状态', ...Object.values(wishStateLabels)]"
          :value="Object.keys(wishStateLabels).indexOf(state) + 1"
          :disabled="commandLocked"
          @change="runPageAction(() => selectFilter('state', $event))"
          ><view>{{ state ? wishStateLabels[state] : '全部状态' }} ▾</view></picker
        >
      </view>
      <text v-if="busy && !rows.length" class="ui-meta">正在加载心愿…</text>
      <view v-if="!busy && !error && !rows.length" class="empty-state"
        ><text class="ui-copy">暂时没有符合条件的心愿</text
        ><text class="ui-copy">换个分类看看，或写下自己的期待。</text></view
      >
      <view
        v-for="wish in rows"
        :id="!own ? 'wish-feed-' + wish.id : undefined"
        :key="wish.id"
        :class="{ 'ui-section': own }"
      >
        <WishPreview
          :wish="wish"
          :own="own"
          :topic-feed="!own && !config.useMock"
          :range="items.length"
          @support-change="sort === 'support' && load()"
        />
        <text v-if="own && wish.hidden" class="ui-copy">运营已隐藏</text>
        <text v-if="own && wish.review_result?.decision === 'rejected'" class="ui-copy"
          >你发布的内容含有违规信息</text
        >

        <navigator
          v-if="own && !config.useMock && canManageApplications(user.user, user.validated, wish)"
          class="ui-link application-queue-link"
          :url="`/pages/applications/index?wishId=${encodeURIComponent(wish.id)}`"
        >
          <text class="ui-copy">查看应愿申请 ›</text>
          <text v-if="wish.unread_application_count" class="ui-text-reset category-pill">
            {{ wish.unread_application_count }} 个新申请
          </text>
        </navigator>
        <view v-if="!config.useMock && own" class="wish-actions">
          <button
            v-if="allowed(wish, 'deleteWishesIdDraft')"
            class="ui-button"
            :disabled="!config.wishWritesReady || writing"
            :loading="isPageActionPending('pages-wishes-index-button-9' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'delete'),
                'pages-wishes-index-button-9' + ':' + wish.id,
              )
            "
          >
            删除草稿
          </button>
          <button
            v-if="allowed(wish, 'postWishesIdSubmitReview')"
            class="ui-button"
            :disabled="!config.wishWritesReady || writing"
            :loading="isPageActionPending('pages-wishes-index-button-10' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'submit'),
                'pages-wishes-index-button-10' + ':' + wish.id,
              )
            "
          >
            提交发布
          </button>
          <button
            v-if="allowed(wish, 'postWishesIdPublish')"
            class="ui-button"
            :disabled="!config.wishWritesReady || writing"
            :loading="isPageActionPending('pages-wishes-index-button-11' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'publish'),
                'pages-wishes-index-button-11' + ':' + wish.id,
              )
            "
          >
            上架
          </button>
        </view>
        <view v-if="config.useMock && own" class="wish-actions">
          <button
            v-if="['draft', 'rejected'].includes(wish.current_state)"
            class="ui-button"
            :loading="isPageActionPending('pages-wishes-index-button-13' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'submit'),
                'pages-wishes-index-button-13' + ':' + wish.id,
              )
            "
          >
            提交合成审核
          </button>
          <button
            v-if="wish.current_state === 'draft'"
            class="ui-button"
            :loading="isPageActionPending('pages-wishes-index-button-14' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'delete'),
                'pages-wishes-index-button-14' + ':' + wish.id,
              )
            "
          >
            删除草稿
          </button>
          <button
            v-if="wish.current_state === 'pending_review'"
            class="ui-button"
            :loading="isPageActionPending('pages-wishes-index-button-15' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'approve'),
                'pages-wishes-index-button-15' + ':' + wish.id,
              )
            "
          >
            演示：审核通过
          </button>
          <button
            v-if="wish.current_state === 'pending_review'"
            class="ui-button"
            :loading="isPageActionPending('pages-wishes-index-button-16' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'reject'),
                'pages-wishes-index-button-16' + ':' + wish.id,
              )
            "
          >
            演示：审核驳回
          </button>
          <button
            v-if="wish.current_state === 'ready'"
            class="ui-button"
            :loading="isPageActionPending('pages-wishes-index-button-17' + ':' + wish.id)"
            @click="
              runPageAction(
                () => act(wish, 'publish'),
                'pages-wishes-index-button-17' + ':' + wish.id,
              )
            "
          >
            合成上架
          </button>
        </view>
      </view>

      <button
        v-if="!own && retryBatchRead"
        class="ui-button"
        :disabled="busy || commandLocked"
        :loading="isPageActionPending('wish-feed-recheck')"
        @click="
          runPageAction(() => retryBatchRead && loadBatch(retryBatchRead), 'wish-feed-recheck')
        "
      >
        {{ retryBatchRead === 'recheck' ? '重试核对当前内容' : '重试加载心愿' }}
      </button>
      <button
        v-if="!config.useMock && cursor && (own || !cursorInvalid)"
        class="ui-button"
        :disabled="busy || commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-18')"
        @click="runPageAction(() => load(true), 'pages-wishes-index-button-18')"
      >
        加载更多
      </button>
    </view>
    <AppSheet v-if="confirmDraftReturn" title="保存心愿草稿？" @close="confirmDraftReturn = false">
      <text class="ui-copy wish-draft-copy">保存到本机后，下次点「许个心愿」可继续编辑。</text>
      <view class="wish-draft-actions">
        <button class="ui-button ui-button-primary" @click="finishDraftReturn(true)">
          保存并返回
        </button>
        <button class="ui-button" @click="finishDraftReturn(false)">不保存</button>
        <button class="ui-button" @click="confirmDraftReturn = false">继续编辑</button>
      </view>
    </AppSheet>
    <FeedActions
      v-if="!editing && !wall"
      :show-refresh="showBatchAction"
      :show-compose="showComposeAction || wishNeedsVerification"
      :refreshing="isPageActionPending('wish-next-batch')"
      :disabled="busy || commandLocked"
      :standalone="!props.mainTab"
      @refresh="runPageAction(nextBatch, 'wish-next-batch', false)"
    >
      <FloatingActionButton
        v-if="showComposeAction"
        :label="config.useMock || user.isLoggedIn ? '＋ 许个心愿' : '登录后许愿'"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-19')"
        @click="runPageAction(composeWish, 'pages-wishes-index-button-19')"
      />
      <FloatingActionButton
        v-else-if="wishNeedsVerification"
        label="认证后许愿"
        url="/pages/verification/index"
      />
    </FeedActions>
  </AppPage>
</template>

<style scoped>
.wish-editor {
  display: grid;
  gap: 24rpx;
}
.wish-editor .ui-label {
  margin: 0;
}
.wish-draft-copy {
  display: block;
  margin: 14px 0;
}
.wish-draft-actions {
  display: grid;
  gap: 8px;
}
.wish-draft-actions .ui-button {
  margin: 0;
}
.segment-tabs {
  margin: 0 0 24rpx;
}
.chip-scroll {
  line-height: 0;
}
.segment-tabs .ui-button {
  font-size: 26rpx;
}
.filter-row {
  display: flex;
  gap: 16rpx;
  margin: 0 0 24rpx;
}
.filter-row .ui-picker {
  flex: 1;
  width: auto;
  min-width: 0;
  min-height: 88rpx;
  padding: 20rpx 24rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 16rpx;
  background: var(--theme-canvas);
}

.duration-options {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}
.duration-options button {
  margin: 0;
  padding: 8rpx 20rpx;
  font-size: 26rpx;
  min-height: 60rpx;
}
.duration-options .selected {
  background: var(--theme-teal);
  color: white;
}
.application-queue-link {
  display: flex;
  align-items: center;
  gap: 16rpx;
  color: var(--theme-teal);
  margin-top: 16rpx;
}

.wish-actions {
  display: flex;
  gap: 12rpx;
  flex-wrap: wrap;
}
.wish-actions button {
  flex: 1;
  margin: 0;
  font-size: 26rpx;
}
</style>

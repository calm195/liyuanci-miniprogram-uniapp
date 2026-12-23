<script setup lang="ts">
import { displayTime } from '@/utils/time'
import AutomaticRead from '@/components/AutomaticRead.vue'
import { editableArticle } from '@/utils/topic-editor'
import EditorHashtagPreview from '@/components/EditorHashtagPreview.vue'
import { restoreFeedHashtagOrigin } from '@/utils/hashtag-navigation'
import { useLogin, useLoginRefresh } from '@/composables/use-login'
import { useContentDraft } from '@/composables/use-content-draft'
import { operationWasNotSent, pendingOperationMessage } from '@/utils/operation-feedback'
import AppPage from '@/components/AppPage.vue'
import AppSheet from '@/components/AppSheet.vue'
import FeedPageHero from '@/components/FeedPageHero.vue'
import type { BoxEvent } from '@/types/task-box'
import TaskBoxFilter from '@/components/TaskBoxFilter.vue'
import { readBoxEvent, myBoxHome } from '@/api/task-box'
import { takeBoxWishEntry } from '@/utils/navigation'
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
import type { WishWriteReceipt, WishInput, WishResult, WishState } from '@/types/wish'
import { boxTag, emptyWish, validateWish, wishStateLabels, publicWishBody } from '@/utils/wish'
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
const boxRange = ref('')
const boxCategory = ref('')
const existingBox = ref('')
async function chooseRange(value: WishInput['category'] | '', name: string) {
  if (own.value || commandLocked.value) return
  boxRange.value = ''
  boxCategory.value = value === 'task_box' ? name : ''
  plazaCategory.value = value
  resetList(true)
  await load()
}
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
const showBatchAction = computed(() => !own.value && !config.useMock)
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
      error.value = '无法打开学生认证。'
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
const boxForm = computed(() => form.value.category === 'task_box')
function bindBox(event: BoxEvent) {
  if (commandLocked.value || editingWish.value || event.phase !== 'collecting' || !event.enabled)
    return
  form.value = {
    ...form.value,
    category: 'task_box',
    task_box_event_id: event.id,
    task_box_event_name: event.name,
    task_box_tag: event.tag,
    task_box_category: event.category,
    task_box_opens_at: event.opens_at,
    expected_task_box_event_version: event.version,
    reward_method: 'sincere_thanks',
    reward_text: undefined,
    duration_days: 7,
  }
}
function sameDraft(draft: WishInput, boxId?: string) {
  return boxId
    ? draft.task_box_event_id === boxId && draft.category === 'task_box'
    : !draft.task_box_event_id && draft.category !== 'task_box'
}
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
  if (boxRange.value && content.task_box_event_id !== boxRange.value) return false
  if (boxCategory.value && content.task_box_category?.trim() !== boxCategory.value) return false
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
          error.value = '部分内容暂未核对。'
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
            ...(boxRange.value
              ? { task_box_event_id: boxRange.value }
              : category.value
                ? { category: category.value }
                : {}),
            ...(boxCategory.value ? { task_box_category: boxCategory.value } : {}),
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
      error.value = '加载失败。'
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
const ownFailed = ref(false)
const progressFailed = ref(false)
const reviewing = computed(() => items.value.some((i) => i.current_state === 'pending_review'))
let reviewOffset = 0
// 只复核已加载页里的待审稿，分组轮转。后台读取不能用首页覆盖翻页结果或改变游标。
async function readProgress() {
  const pending = items.value.filter((row) => row.current_state === 'pending_review')
  if (!pending.length || !user.validated || !session.getToken()) return
  const offset = reviewOffset % pending.length
  const batch = pending.slice(offset, offset + 4)
  reviewOffset = offset + batch.length
  let failed = false
  const read = generation
  const owner = user.user?.id
  const epoch = session.getEpoch()
  const current = () =>
    visible.value &&
    read === generation &&
    own.value &&
    !editing.value &&
    !commandLocked.value &&
    owner === user.user?.id &&
    epoch === session.getEpoch()
  busy.value = true
  try {
    await Promise.all(
      batch.map(async (row) => {
        try {
          const latest = await getOwnWish(row.id)
          if (!current() || !user.validated || latest.id !== row.id) return
          const index = items.value.indexOf(row)
          if (index >= 0) items.value.splice(index, 1, latest)
        } catch (failure) {
          if (!current()) return
          if (
            failure instanceof RequestError &&
            [401, 403, 404, 410].includes(failure.statusCode)
          ) {
            items.value = items.value.filter((item) => item !== row)
          } else failed = true
        }
      }),
    )
  } finally {
    if (current()) progressFailed.value = failed
    if (read === generation) busy.value = false
  }
}
function recoverList() {
  if (!visible.value || commandLocked.value || busy.value || editing.value || wall.value) return
  if (own.value) return ownFailed.value ? load() : readProgress()
  if (retryBatchRead.value) return loadBatch(retryBatchRead.value)
}
async function load(more = false) {
  ownFailed.value = false
  progressFailed.value = false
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
      ownFailed.value = true
      error.value = '加载失败'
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
  if (value) progressNotice.value = ''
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
// 一个备用键保存另写的同类型稿件。离开后先续办备用稿，提交仅清理本人对应的那一份。
const alternateKey = (base: string) => 'alternate-' + (base || 'new')
let localTarget = ''
const draftChoice = ref<{
  wish?: WishResult
  alternate: boolean
  target: string
  box?: BoxEvent
  cloud: boolean
  deleting: boolean
} | null>(null)
const progressNotice = ref('')
function writeAnother() {
  const choice = draftChoice.value
  if (!choice || choice.box || choice.wish || choice.alternate || commandLocked.value) return
  edit(undefined, choice.box, alternateKey(choice.target), true)
}
async function chooseDraft(discard = false) {
  const choice = draftChoice.value
  if (!choice || commandLocked.value) return
  if (discard && !choice.deleting) {
    choice.deleting = true
    return
  }
  if (discard && !localDraft.drop(choice.target)) {
    error.value = '本机草稿未删除，请保留当前页面。'
    return
  }
  if (choice.cloud && !discard) {
    draftChoice.value = null
    cancelEdit()
    if (own.value) await load()
    else await tab(true)
    return
  }
  edit(choice.wish, choice.box, choice.target)
}
function edit(wish?: WishResult, box?: BoxEvent, chosen?: string, another = false) {
  if (commandLocked.value) return
  if (!config.useMock && !(wish ? allowed(wish, 'putWishesIdContent') : canCreate.value)) {
    error.value = '当前心愿不可编辑。'
    return
  }
  localDraft.pause()
  const boxId = box?.id || wish?.task_box_event_id || wish?.own_content?.task_box_event_id
  const base = wish?.id || (box ? 'box-' + box.id : '')
  const spare = alternateKey(base)
  const target = chosen ?? (!wish && localDraft.probe(spare) ? spare : base)
  const stored = localDraft.probe(target)
  if (
    stored &&
    ('unavailable' in stored ||
      ('value' in stored && (!stored.value || !sameDraft(stored.value, boxId))))
  ) {
    error.value = '本机草稿暂不可读取，已保留原稿。'
    return
  }
  draftChoice.value = null
  localTarget = target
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
  if (box) bindBox(box)
  // 从云端列表打开同一稿件时，绑定记录仅用于防止重复新建；本机有未保存正文仍要主动选择。
  const boundToCurrent = stored && 'cloudId' in stored && wish && stored.cloudId === wish.id
  if (stored && !boundToCurrent && (chosen === undefined || another)) {
    draftChoice.value = {
      target,
      box,
      wish,
      cloud: 'cloudId' in stored,
      deleting: false,
      alternate: target === spare,
    }
    return
  }
  if (
    !localDraft.open(target, wish?.version, (draft) => {
      if (sameDraft(draft, boxId)) form.value = draft
    }) &&
    !config.useMock
  ) {
    cancelEdit()
    error.value = '暂时无法打开本机草稿，已保留原稿。'
    return
  }
  if (box) bindBox(box)
  if (wish && boxId) {
    form.value.category = 'task_box'
    form.value.task_box_event_id = boxId
    form.value.task_box_event_name =
      wish.task_box_event_name ?? wish.own_content?.task_box_event_name
    form.value.task_box_opens_at = wish.task_box_opens_at ?? wish.own_content?.task_box_opens_at
    form.value.task_box_category = wish.task_box_category ?? wish.own_content?.task_box_category
    form.value.task_box_tag = wish.task_box_tag ?? wish.own_content?.task_box_tag
    form.value.expected_task_box_event_version =
      wish.task_box_event_version ??
      wish.own_content?.expected_task_box_event_version ??
      wish.own_content?.task_box_event_version
  }
}

function composeWish() {
  if (commandLocked.value || editing.value) return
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
class DraftMismatch extends Error {}
// 恢复送审前必须只读确认原编号、正文版本和活动轮次，已受理的命令无需重放。
async function reviewAccepted(
  target: WishResult | WishWriteReceipt,
  eventId?: string,
  eventVersion?: number,
) {
  const latest = await getOwnWish(target.id)
  const content = latest.own_content
  if (
    latest.id !== target.id ||
    latest.content_version !== target.content_version ||
    !Number.isSafeInteger(latest.version) ||
    latest.version < target.version ||
    (latest.task_box_event_id ?? content?.task_box_event_id) !== eventId ||
    (content?.task_box_event_id && content.task_box_event_id !== eventId) ||
    (content && (content.category === 'task_box') !== !!eventId)
  )
    throw new DraftMismatch()
  if (
    ['pending_review', 'published', 'ready'].includes(latest.current_state) ||
    (latest.current_state === 'rejected' &&
      (target.current_state !== 'rejected' || latest.version > target.version))
  )
    return true
  let version = latest.task_box_event_version ?? content?.task_box_event_version
  if (eventId && eventVersion !== undefined && version === undefined) {
    const event = await readBoxEvent(eventId)
    if (!event || !event.enabled || event.phase !== 'collecting' || event.id !== eventId)
      throw new DraftMismatch()
    version = event.version
  }
  if (
    latest.version !== target.version ||
    latest.current_state !== target.current_state ||
    (eventId && eventVersion !== undefined && version !== eventVersion) ||
    !canWishAction(
      user.user,
      user.validated,
      latest,
      target.id,
      'postWishesIdSubmitReview',
      publishingPolicy.requiresVerification('wish'),
    )
  )
    throw new DraftMismatch()
  return false
}
function checkSubmitted(
  receipt: WishWriteReceipt,
  target: WishWriteReceipt | WishResult,
  eventId?: string,
) {
  if (
    receipt?.id !== target.id ||
    receipt.content_version !== target.content_version ||
    !Number.isSafeInteger(receipt.version) ||
    receipt.version < target.version ||
    (receipt.task_box_event_id && receipt.task_box_event_id !== eventId) ||
    !(
      ['pending_review', 'published', 'ready', 'rejected'].includes(receipt.current_state) ||
      (target.current_state === receipt.current_state &&
        ['matching', 'realized', 'fulfilled'].includes(target.current_state))
    )
  )
    throw new DraftMismatch()
}
async function save(submit = false) {
  if (draftChoice.value || topicEditor.value?.finish() === false) return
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
      const originalEpoch = session.getEpoch()
      if (wish && ['published', 'pending_review', 'ready'].includes(wish.current_state)) {
        const result = await uni.showModal({
          title: '确认修改心愿',
          content: boxForm.value
            ? '修改后需要重新审核，是否继续？'
            : `修改后将下架并重新审核，${wish.application_count ?? 0}条当前应愿申请可能失效。仅补充信息可使用作者补充。`,
          confirmText: '保存修改',
        })
        if (
          !result.confirm ||
          !visible.value ||
          session.getEpoch() !== originalEpoch ||
          editingWish.value !== wish ||
          !allowed(wish, 'putWishesIdContent')
        )
          return
      }
      const target = wish ? { ...wish } : null
      let saved: WishWriteReceipt | undefined
      let submitted = false
      const localKey = localTarget
      await write(
        async (key, active) => {
          if (!saved) {
            const result = target
              ? await updateWish(target, input, false, key)
              : await createWish(input, key)
            if (!active()) return
            if (
              typeof result?.id !== 'string' ||
              !result.id.trim() ||
              (target && result.id !== target.id) ||
              !Number.isSafeInteger(result.version) ||
              result.version <= 0 ||
              !Number.isSafeInteger(result.content_version) ||
              result.content_version <= 0
            )
              throw new RequestError('草稿回执不完整。', -2)
            saved = result
            if (pendingWrite.value) pendingWrite.value.savedDraft = result.id
            localDraft.bindCloud(result.id, result.content_version)
            // 从本人列表修改后，旧内容版本已失效。仅释放确实指向被修改版本的本地新建入口。
            if (target) {
              const base = input.task_box_event_id ? 'box-' + input.task_box_event_id : ''
              localDraft.finishCloud(base, target.id, target.content_version)
              localDraft.finishCloud(alternateKey(base), target.id, target.content_version)
            }
          }
          const eventId = input.task_box_event_id
          if (
            (saved.task_box_event_id && saved.task_box_event_id !== eventId) ||
            (!eventId && input.category === 'task_box')
          )
            throw new DraftMismatch()
          if (
            saved.current_state !== 'draft' &&
            !(
              target &&
              saved.current_state === target.current_state &&
              ['matching', 'realized', 'fulfilled'].includes(saved.current_state)
            )
          )
            throw new DraftMismatch()
          // 旧回执没有期次时只读本人详情。送审超时也先核对同一版本，禁止重建草稿。
          if ((eventId && !saved.task_box_event_id) || submitted) {
            const accepted = await reviewAccepted(
              saved,
              eventId,
              input.expected_task_box_event_version,
            )
            if (!active()) return
            if (accepted) {
              localDraft.finishCloud(localKey, saved.id, saved.content_version)
              return
            }
          }
          if (submit && active()) {
            submitted = true
            const receipt = await submitWishReview(saved, key + '-submit')
            if (!active()) return
            checkSubmitted(receipt, saved, eventId)
          }
          if (submit && active()) localDraft.finishCloud(localKey, saved.id, saved.content_version)
        },
        submit
          ? boxForm.value
            ? '已送审，仍在本期收集时方可发布'
            : '已提交，正在审核'
          : '草稿已保存',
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
      let submitted = false
      await write(
        async (key, active) => {
          if (action === 'submit') {
            const eventId = target.task_box_event_id ?? target.own_content?.task_box_event_id
            const version =
              target.task_box_event_version ?? target.own_content?.task_box_event_version
            const accepted = submitted && (await reviewAccepted(target, eventId, version))
            if (!active()) return
            if (!accepted) {
              submitted = true
              const receipt = await submitWishReview(target, key)
              if (active()) checkSubmitted(receipt, target, eventId)
            }
          } else if (action === 'publish') await publishWish(target, key)
          else await deleteWishDraft(target, key)
          if (active() && (action === 'submit' || action === 'delete')) {
            const eventId = target.task_box_event_id ?? target.own_content?.task_box_event_id
            localDraft.finishCloud(
              eventId ? 'box-' + eventId : '',
              target.id,
              target.content_version,
            )
            localDraft.finishCloud(
              alternateKey(eventId ? 'box-' + eventId : ''),
              target.id,
              target.content_version,
            )
            localDraft.finishCloud(target.id, target.id, target.content_version)
          }
        },
        action === 'submit'
          ? wish.task_box_event_id
            ? '已送审，仍在本期收集时方可发布'
            : '已提交，正在审核'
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
// 缺建稿回执时只读本期本人进度和指定原稿，禁止把两台设备的相似稿件自动合并或重发。
async function verifyCreatedBox(active: () => boolean) {
  const eventId = form.value.task_box_event_id
  const home = await myBoxHome()
  if (!active()) return
  const id = home.box?.wish_id
  if (!id || home.event?.id !== eventId) {
    error.value = '尚未核实本期原稿，已保留当前输入。请稍后再查。'
    return
  }
  const original = await getOwnWish(id)
  if (!active()) return
  if (
    original.id !== id ||
    (original.task_box_event_id ?? original.own_content?.task_box_event_id) !== eventId ||
    !original.own_content ||
    !Number.isSafeInteger(original.content_version)
  )
    throw new Error('原稿无法核对')
  existingBox.value = id
  error.value =
    original.own_content.body === form.value.body && original.own_content.title === form.value.title
      ? '本期已存在同题原稿，请查看原稿核对进度。'
      : '本期已有其他原稿，当前输入已保留。'
}
function viewExisting() {
  if (!existingBox.value || writing.value) return
  if (!localDraft.persist()) {
    error.value = '本机保存失败，当前输入已保留。'
    return
  }
  const id = existingBox.value
  pendingWrite.value = null
  cancelEdit()
  uni.navigateTo({ url: '/pages/wish-detail/index?id=' + encodeURIComponent(id) + '&manage=1' })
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
    attempt.owner === user.user?.id &&
    writeId === writeGeneration
  writing.value = true
  error.value = ''
  try {
    if (!firstAttempt && attempt.createsDraft && !attempt.savedDraft) {
      if (boxForm.value) {
        await verifyCreatedBox(isCurrent)
        return
      }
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
    const createdBox = attempt.createsDraft && boxForm.value
    cancelEdit()
    if (createdBox) {
      uni.navigateBack()
      return
    }
    if (attempt.createsDraft && !own.value) {
      progressNotice.value = attempt.message
      if (!batchReady.value) await load()
      else if (scrollTop > 0) {
        await nextTick()
        uni.pageScrollTo({ scrollTop, duration: 0 })
      }
      return
    }
    own.value = true
    await load()
  } catch (failure) {
    if (!isCurrent()) return
    const status = failure instanceof RequestError ? failure.statusCode || failure.code : 0
    if (
      failure instanceof RequestError &&
      failure.error_code === 'TASK_BOX_ALREADY_CREATED' &&
      boxForm.value &&
      attempt.createsDraft &&
      !attempt.savedDraft
    ) {
      pendingWrite.value = null
      error.value = '本期已有任务盒，已保留你的输入，请核对原稿。'
      await verifyCreatedBox(isCurrent).catch(() => {
        if (isCurrent()) error.value = '本期已有任务盒，暂时无法核对进度。当前输入已保留。'
      })
      return
    }
    if (failure instanceof DraftMismatch) {
      pendingWrite.value = null
      cancelEdit()
      rememberPlaza()
      own.value = true
      await load()
      if (visible.value && epoch === session.getEpoch())
        error.value = '草稿期次、版本或状态已变化，未继续送审。请在我的心愿核对。'
      return
    }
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
        error.value = '草稿已存入草稿箱，未送审。请核对状态后再操作。'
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
        error.value = '当前无法完成操作，请核对资格和心愿状态。'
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
  if (kind === 'category' && !boxForm.value && categories[index])
    form.value.category = categories[index].value
  if (kind === 'campus' && campuses[index]) form.value.campus = campuses[index].value
  if (kind === 'reward_method' && rewards[index]) {
    form.value.reward_method = rewards[index].value
    if (form.value.reward_method !== 'custom') delete form.value.reward_text
  }
}
function cancelEdit() {
  existingBox.value = ''
  draftChoice.value = null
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
function leaveEditor() {
  if (commandLocked.value) return
  if (imagesBusy.value || imagesPicking.value) {
    error.value = '请等待图片处理完成，或移除未完成的图片后再返回。'
    return
  }
  if (!draftChoice.value && !config.useMock && !localDraft.persist()) {
    error.value = '本机草稿保存失败，请重试或继续编辑。'
    return
  }
  if (boxForm.value && !editingWish.value && !props.mainTab) {
    uni.navigateBack()
    return
  }
  cancelEdit()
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
  if (draftChoice.value || topicEditor.value?.finish() === false) return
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
  if (kind === 'category' && !own.value) {
    boxRange.value = ''
    boxCategory.value = ''
  }
  if (kind === 'category') category.value = categories[index]?.value || ''
  if (kind === 'campus') campus.value = campuses[index]?.value || ''
  if (kind === 'state') state.value = (Object.keys(wishStateLabels)[index] as WishState) || ''
  resetList(!own.value)
  return load()
}
function clearProjection(keepRound = false, keepPlaza = false) {
  existingBox.value = ''
  draftChoice.value = null
  progressNotice.value = ''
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
  if ('category' in query) {
    if (!ownView) {
      boxCategory.value = ''
      boxRange.value = query.category === 'task_box' ? query.event || '' : ''
    }
    category.value =
      !ownView && query.category === 'task_box'
        ? 'task_box'
        : categories.find((item) => item.value === query.category)?.value || ''
  }
  if (ownView) {
    const selectedState = query.state
    state.value =
      typeof selectedState === 'string' &&
      Object.prototype.hasOwnProperty.call(wishStateLabels, selectedState)
        ? (selectedState as WishState)
        : ''
  } else if (batchReady.value) useRememberedPlaza()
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
  const compose = query?.compose === '1'
  const fromBox = compose && 'box' in query
  const requested = query?.box
  const owner = user.user?.id
  const epochAtEntry = session.getEpoch()
  if (
    fromBox &&
    (props.mainTab ||
      config.useMock ||
      !requested ||
      !takeBoxWishEntry(requested, owner, epochAtEntry))
  ) {
    error.value = '请从首页正在收集的活动发起任务盒。'
    return
  }
  if (!config.useMock)
    await Promise.all([publishingPolicy.refresh(), user.refresh(false, true).catch(() => {})])
  if (!visible.value || entry !== entryGeneration) return
  if ((returningToDraft || pendingWrite.value) && editing.value) return
  if (compose) {
    if (config.useMock || (config.wishWritesReady && canCreate.value)) {
      if (fromBox && requested) {
        // 入场与读取期次之间可能发生停收、切号或撤权。失败时不能回落到普通心愿。
        const current = () =>
          visible.value &&
          entry === entryGeneration &&
          epochAtEntry === session.getEpoch() &&
          owner === user.user?.id &&
          !editing.value
        if (!current()) return
        const progress = await myBoxHome().catch(() => null)
        if (!current()) return
        const event = progress?.event
        if (
          !event ||
          event.id !== requested ||
          !event.enabled ||
          event.phase !== 'collecting' ||
          !progress?.can_create ||
          progress.box
        ) {
          error.value = !progress
            ? '暂时无法核对活动，请返回首页重试。'
            : progress.box
              ? '本期已有任务盒，请返回首页继续原稿。'
              : '本期暂不能发起。'
          return
        }
        edit(undefined, event)
      } else if (!editing.value) edit()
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
      error.value = '当前心愿不可编辑。'
    }
    return
  }
  if (compose && user.isLoggedIn)
    error.value = wishNeedsVerification.value ? '请先完成学生认证再许愿。' : '当前无法发布心愿。'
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
    :box-layout="!editing"
    :tab="props.mainTab ? 'pond' : undefined"
    :title="props.mainTab ? '心愿池' : undefined"
    @tab-reselect="requestDraftReturn"
  >
    <view v-if="!editing" class="hero">
      <image class="pavilion" mode="aspectFill" src="/static/illustrations/pavilion.png" />
      <view class="fade" />
      <view class="lead">{{
        wall ? '心愿实现的时刻' : own ? '我的心愿与进展' : '让每一份期待有回响'
      }}</view>
      <view class="intro">投一枚心愿，也做一次别人的锦鲤。</view>
    </view>
    <FeedPageHero
      v-else
      :title="boxForm ? '发起任务盒' : '写下一份小小期待'"
      description="保留真实的期待，说明你希望获得怎样的帮助。"
      illustration="pavilion"
    />
    <text v-if="config.useMock" class="ui-text-reset notice"
      >合成演示 · 仅填写虚构内容，不发送 API</text
    >
    <view v-if="!editing" class="segment-tabs pond-tabs">
      <button
        class="ui-button"
        :class="{ selected: !own && !wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-1')"
        @click="runPageAction(() => tab(false), 'pages-wishes-index-button-1')"
      >
        <view class="tab-label">心愿广场<view class="marker" /></view>
      </button>
      <button
        class="ui-button"
        :class="{ selected: wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('src-pages-wishes-index.vue-action-2')"
        @click="runPageAction(() => tab(false, true), 'src-pages-wishes-index.vue-action-2')"
      >
        <view class="tab-label">还愿墙<view class="marker" /></view>
      </button>
      <button
        class="ui-button"
        :class="{ selected: own && !wall }"
        :disabled="commandLocked"
        :loading="isPageActionPending('pages-wishes-index-button-2')"
        @click="runPageAction(() => tab(true), 'pages-wishes-index-button-2')"
      >
        <view class="tab-label">我的心愿<view class="marker" /></view>
      </button>
    </view>
    <view v-if="!editing && !own && !wall && progressNotice" class="ui-section"
      ><text>{{ progressNotice }}</text
      ><button class="ui-link" @click="tab(true)">查看进度 ›</button></view
    >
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
    <button v-if="existingBox" class="ui-button" :disabled="writing" @click="viewExisting">
      保留本机输入并查看原稿
    </button>
    <view v-if="draftChoice" class="ui-section ui-stack">
      <text class="ui-copy">{{
        draftChoice.deleting
          ? '确认放弃本机副本？云端和其他草稿不会受影响。'
          : draftChoice.cloud
            ? '这份草稿已保存到云端，请在我的心愿中核对进度。'
            : draftChoice.alternate
              ? '有一份另写的草稿，原稿仍保留。'
              : boxForm
                ? '有一份本期任务盒草稿'
                : '有一份普通心愿草稿'
      }}</text>
      <button class="ui-button ui-button-primary" @click="chooseDraft()">
        {{ draftChoice.cloud ? '查看我的心愿' : '继续草稿' }}
      </button>
      <button
        v-if="!boxForm && !draftChoice.wish && !draftChoice.alternate && !draftChoice.deleting"
        class="ui-button"
        @click="writeAnother"
      >
        保留草稿，另写一份
      </button>
      <button class="ui-button" @click="chooseDraft(true)">
        {{ draftChoice.deleting ? '确认放弃' : draftChoice.cloud ? '清除本机记录' : '放弃草稿' }}
      </button>
      <button class="ui-button" @click="leaveEditor">返回</button>
    </view>
    <view v-else-if="editing && !wall" class="ui-section wish-editor">
      <text v-if="limitedRevision" class="ui-copy">
        这条心愿已有应愿记录，可修改标题、正文和配图。原应愿继续办理。
      </text>
      <view v-if="boxForm" class="ui-stack">
        <view class="box-form-cover">
          <view class="stamp">✦ {{ form.task_box_category?.trim() }} · 发起任务盒</view>
          <view class="editor-title">{{ form.task_box_event_name || '任务盒' }}</view>
          <view v-if="form.task_box_opens_at" class="date"
            >{{ displayTime(form.task_box_opens_at) }} 统一开启</view
          ></view
        >
        <text class="ui-copy"
          >{{ boxTag(form.task_box_tag) }} · 默认标签已锁定，发布后不可修改题面。</text
        >
      </view>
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
          v-if="!limitedRevision && !boxForm"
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
        :alias="
          editingWish?.public?.identity_mode === 'semi'
            ? editingWish.public.author?.nickname
            : undefined
        "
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
      <template v-if="!boxForm">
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
      </template>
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
        {{ config.useMock ? '保存合成草稿' : boxForm ? '提交任务盒心愿' : '提交普通心愿' }}</button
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
        @click="runPageAction(leaveEditor, 'pages-wishes-index-button-4')"
      >
        返回
      </button>
    </view>

    <view v-else-if="!wall">
      <ContentSearchBar
        v-if="!own && !config.useMock"
        plaza
        :keyword="keyword"
        :sort="sort"
        :disabled="busy || commandLocked"
        @search="search"
      />
      <TaskBoxFilter
        v-if="!own && !config.useMock"
        :category="category"
        :event-id="boxRange"
        :name="boxCategory"
        :disabled="commandLocked"
        @choose="chooseRange"
      />
      <scroll-view v-else class="chip-scroll" scroll-x :show-scrollbar="false">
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
      <view class="filter-row" :class="{ plaza: !own }">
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
        ><text class="ui-copy">{{
          boxCategory || boxRange
            ? '请核对原活动、重选分类或清除筛选。'
            : '换个分类看看，或写下自己的期待。'
        }}</text></view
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
            :disabled="!config.wishWritesReady || commandLocked"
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
            :disabled="!config.wishWritesReady || commandLocked"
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
            :disabled="!config.wishWritesReady || commandLocked"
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
      <text class="ui-copy wish-draft-copy">{{
        boxForm
          ? '保存到本机后，可从本期任务盒列表继续编辑。'
          : '保存到本机后，下次点「许个心愿」可继续编辑。'
      }}</text>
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
      :plaza="!own"
      :show-refresh="showBatchAction"
      :show-compose="showComposeAction || wishNeedsVerification"
      :refreshing="isPageActionPending('wish-next-batch')"
      :disabled="busy || commandLocked || !batchReady || (!rows.length && !cursor)"
      :standalone="!props.mainTab"
      @refresh="runPageAction(nextBatch, 'wish-next-batch', false)"
    >
      <FloatingActionButton
        v-if="showComposeAction"
        :plaza="!own"
        :label="config.useMock || user.isLoggedIn ? '＋ 发起心愿' : '登录后许愿'"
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
  <AutomaticRead
    :enabled="!editing && !wall && (own ? ownFailed || reviewing : !!retryBatchRead)"
    :busy="busy || commandLocked"
    :interval="own && !ownFailed && !progressFailed ? 30000 : 0"
    @read="recoverList()"
  />
</template>

<style scoped lang="scss">
@use './task-box-paper' as p;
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
.chip-scroll {
  line-height: 0;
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
.hero {
  position: relative;
  height: 145rpx;
  padding: 5rpx 0 0;
}
.pavilion,
.fade {
  position: absolute;
  right: -16rpx;
  top: 0;
  width: 236rpx;
  height: 135rpx;
  opacity: 0.64;
}
.fade {
  opacity: 1;
  background:
    linear-gradient(90deg, var(--pond-canvas, #fefdf9), transparent 56%),
    linear-gradient(0deg, var(--pond-canvas, #fefdf9) 7%, transparent 32%);
}
.lead,
.intro {
  position: relative;
}
.lead {
  font-size: 40rpx;
  line-height: 56rpx;
  font-weight: 750;
}
.intro {
  font-size: 23rpx;
  line-height: 38rpx;
  color: #8c969e;
  margin-top: 5rpx;
}
.segment-tabs.pond-tabs {
  display: flex;
  background: transparent;
  border-radius: 0;
  margin: 0 -31rpx 24rpx;
  padding: 0 27rpx;
  height: 81rpx;
  border-bottom: 2rpx solid var(--pond-divider, #eee9e1);
}
.segment-tabs.pond-tabs .ui-button {
  @include p.action;
  border: 0;
  flex: 1;
  font-size: 27rpx;
  color: #828e97;
  position: relative;
}
.segment-tabs.pond-tabs .ui-button.selected {
  color: var(--pond-ink, #222a32);
  font-weight: 700;
}
.tab-label {
  position: relative;
  display: flex;
  align-items: center;
  height: 100%;
  white-space: nowrap;
}
.pond-tabs .ui-button[loading]::before {
  position: absolute;
  left: 5rpx;
  width: 22rpx;
  height: 22rpx;
  margin: 0;
}
.pond-tabs .selected .marker {
  left: 50%;
  transform: translateX(-50%);
  position: absolute;
  bottom: -2rpx;
  width: 52rpx;
  height: 5rpx;
  border-radius: 6rpx;
  background: #d65f47;
}

.hero {
  color: var(--pond-ink, #222a32);
  line-height: 1.5;
}
.segment-tabs.pond-tabs .ui-button.selected::after {
  display: none;
}
.filter-row.plaza {
  padding: 0;
  margin: 0 0 26rpx;
  display: block;
}
.filter-row.plaza .ui-picker {
  margin: 0;
  height: 78rpx;
  min-height: 0;
  display: flex;
  align-items: center;
  background: white;
  border: 2rpx solid #ece2d6;
  padding: 0 23rpx;
  border-radius: 20rpx;
  color: #505b64;
  font-size: 25rpx;
}
.box-form-cover {
  @include p.cream;
  padding: 32rpx;
  border-radius: 28rpx;
  overflow-wrap: anywhere;
}
.box-form-cover .editor-title {
  font-size: 33rpx;
  color: #843524;
  font-weight: 700;
  margin: 16rpx 0 8rpx;
}
.box-form-cover .stamp,
.box-form-cover .date {
  font-size: 23rpx;
  color: #a17b5f;
}
</style>

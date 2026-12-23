<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import CommentFeedback from './CommentFeedback.vue'
import CommentThread from '@/components/CommentThread.vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentReplies from '@/components/CommentReplies.vue'
import CommentIdentity from './CommentIdentity.vue'
import CommentTime from './CommentTime.vue'
import type { IdentityInput } from '@/types/whispers'
import { useCommentIdentity } from '@/stores/comment-identity'
import { ownWishComment } from '@/api/comments'
import CommentComposer from '@/components/CommentComposer.vue'
import {
  listWishComments,
  listOwnWishComments,
  createWishComment,
  updateWishComment,
  withdrawWishComment,
  setWishComments,
  interactionKey,
} from '@/api/interactions'
import type { WishComment } from '@/types/interactions'
import {
  useWishCommentCommands,
  type CommentCommand,
  type CommentControlCommand,
} from '@/stores/wish-comment-commands'
import { contentSafetyMessage } from '@/utils/content-safety'
import { session } from '@/utils/session'
import { useUserStore } from '@/stores/user'
import { useLogin } from '@/composables/use-login'
import {
  mergeLocated,
  useCommentLocation,
  useOwnCommentRefresh,
} from '@/composables/use-comment-location'
import { canExpandReplies, mergePublicComments } from '@/utils/comment-order'
const props = defineProps<{
  wishId: string
  editComment?: string
  commentCount?: number
  taskBox?: boolean
  version: number
  contentVersion?: number
  commentsEpoch?: number
  commentsOpen?: boolean
  canCreateComment?: boolean
  requiresVerification?: boolean
  owner?: boolean
  browseOnly?: boolean
  refreshTarget?: (id: string) => Promise<boolean>
}>()
// 开盒后的总数包含上方任务和楼内回复，不代表下方普通讨论区的条数。
const discussion = computed(() =>
  props.taskBox
    ? { title: '普通讨论', count: undefined, empty: '暂无公开的普通评论' }
    : { title: '评论', count: props.commentCount, empty: '还没有公开评论' },
)
const emit = defineEmits<{ refresh: []; consumed: [] }>()
const user = useUserStore()
const { requestLogin } = useLogin()
const readComments = (options?: Parameters<typeof listWishComments>[1]) =>
  listWishComments(props.wishId, options, !!props.browseOnly)
const recovery = useWishCommentCommands()
const location = useCommentLocation<WishComment>(
  'wish',
  () => props.wishId,
  () => props.contentVersion,
)
const { highlighted } = location
const roots = ref<WishComment[]>([])
const supplements = ref<WishComment[]>([])
const own = ref<WishComment[]>([])
const rootCursor = ref<string | null>(null)
const supplementCursor = ref<string | null>(null)
const ownCursor = ref<string | null>(null)
const replies = ref<
  Record<
    string,
    { items: WishComment[]; cursor: string | null; before?: boolean; after?: string | null }
  >
>({})
const expandedReplies = ref<Record<string, boolean>>({})
const busy = ref(false)
const writing = ref(false)
const error = ref('')
// 把读取重试和写入错误分别保存；浮窗消失时仍知道应当请求哪一页或哪一楼。
const readError = ref('')
const failedRead = ref('')
function startRead() {
  readError.value = ''
  failedRead.value = ''
}
function failRead(key: string, message: string) {
  failedRead.value = key
  readError.value = message
}
const body = ref('')
const kind = ref<'comment' | 'author_supplement'>('comment')
const composerOpen = ref(false)
const identity = ref<IdentityInput>({ mode: 'anonymous' })
const identities = useCommentIdentity()
const choosing = ref(false)
const invalid = ref('')
const preparing = ref(false)
const returningNickname = ref(false)
function openNickname(target?: string) {
  if (locked.value || editing.value || !props.wishId || !session.getToken()) return
  const id = props.wishId
  const snapshot = {
    body: body.value,
    reply: reply.value,
    identity: identity.value,
    invalid: invalid.value,
    revision: props.contentVersion,
  }
  recovery.drafts[id] = snapshot
  uni.hideKeyboard?.()
  uni.navigateTo({
    url: target === 'profile' ? '/pages/settings/index' : '/pages/whispers/settings?rename=1',
    fail: () => {
      delete recovery.drafts[id]
      error.value = '无法打开昵称设置。'
    },
  })
}
function restoreNickname() {
  const saved = recovery.drafts?.[props.wishId]
  if (!saved || pending.value || props.browseOnly || !session.getToken()) return
  returningNickname.value = true
  body.value = saved.body
  reply.value = saved.revision === props.contentVersion ? saved.reply : null
  identity.value = saved.identity
  invalid.value = saved.invalid
  composerOpen.value = true
  if (saved.reply && !reply.value) error.value = '原帖已更新，正文已保留，请重新选择回复对象。'
}
function choose(id: IdentityInput) {
  identity.value = id
  invalid.value = ''
}
function prime() {
  if (
    returningNickname.value ||
    body.value ||
    editing.value ||
    pending.value ||
    !session.getToken()
  )
    return
  identity.value = identities.preference
  invalid.value = identities.warning
}
watch(() => identities.candidates, prime)
watch(composerOpen, (opened) => {
  if (opened) {
    prime()
    void identities.refresh()
  } else {
    choosing.value = false
  }
})
const ownExpanded = ref(false)
const reply = ref<WishComment | null>(null)
const editing = ref<WishComment | null>(null)
const pending = ref<CommentCommand | null>(null)
const pendingControl = ref<CommentControlCommand | null>(null)
// 微信在页面返回时可能先挂载旧视图，再同步属性。保留到主动编辑、取消或离页，避免首次挂载提前消费。
watch([body, identity, reply], () => {
  const saved = recovery.drafts?.[props.wishId]
  if (
    !saved ||
    !returningNickname.value ||
    !composerOpen.value ||
    !visible ||
    !mounted ||
    saved.revision !== props.contentVersion
  )
    return
  saved.body = body.value
  saved.identity = identity.value
  saved.invalid = invalid.value
  saved.reply = reply.value
})
function rememberCommand() {
  recovery.save(props.wishId, { pending: pending.value, control: pendingControl.value })
}
function restoreCommand() {
  const saved = props.browseOnly ? null : recovery.get(props.wishId)
  pending.value = saved?.pending ?? null
  pendingControl.value = saved?.control ?? null
  restoreNickname()
  if (pending.value) {
    body.value = pending.value.input.body
    kind.value = pending.value.input.kind
    if (pending.value.input.identity) choose(pending.value.input.identity)
    composerOpen.value = true
  }
  if (pending.value || pendingControl.value) error.value = '操作结果尚未确认，请使用原请求重试。'
}
function revokeOnDenied(failure: unknown) {
  const status = (failure as { statusCode?: number }).statusCode
  if (![401, 403, 404, 409].includes(status ?? 0)) return false
  recovery.remove(props.wishId)
  location.clear()
  clear()
  error.value = '当前评论访问权限已变化。'
  return true
}
let generation = 0
let readGeneration = 0
let contextRead: Promise<void> = Promise.resolve()
let mounted = true
let visible = true
let openingVerification = false
const commentOpen = computed(() => props.commentsOpen !== false)
const needsVerification = computed(
  () =>
    !props.browseOnly &&
    commentOpen.value &&
    user.isLoggedIn &&
    !user.user?.penalty_notice &&
    !!props.requiresVerification &&
    user.user?.verification !== 'verified',
)
const canWrite = computed(
  () =>
    !props.browseOnly &&
    user.isLoggedIn &&
    !user.user?.penalty_notice &&
    commentOpen.value &&
    !needsVerification.value &&
    props.canCreateComment !== false,
)
const canSubmit = computed(
  () =>
    canWrite.value &&
    (!editing.value || editing.value.allowed_actions?.includes('wishCommentUpdate') === true),
)
function openVerification() {
  if (!needsVerification.value || writing.value || openingVerification) return
  openingVerification = true
  uni.navigateTo({
    url: '/pages/verification/index',
    fail: () => {
      openingVerification = false
      error.value = '无法打开学生认证。'
    },
  })
}
async function toggleComposer() {
  if (identities.upgrade('wish') && !pending.value) {
    error.value = '请更新小程序后再发言'
    return
  }
  if (needsVerification.value && !pending.value) {
    openVerification()
    return
  }
  if (pending.value || canWrite.value) {
    composerOpen.value = !composerOpen.value
    return
  }
  if (!commentOpen.value) return
  if (props.browseOnly) {
    uni.$emit('app:notice', { message: '请先点击微信的「前往小程序」，再继续操作。', kind: 'info' })
    return
  }
  if (user.isLoggedIn) return
  const id = props.wishId
  requestLogin(async () => {
    if (props.refreshTarget && !(await props.refreshTarget(id))) return
    await nextTick()
    if (visible && mounted && props.wishId === id && canWrite.value) composerOpen.value = true
  })
}
const locked = computed(
  () => preparing.value || writing.value || !!pending.value || !!pendingControl.value,
)
const ownRefresh = useOwnCommentRefresh<WishComment>(
  () => (ownExpanded.value && visible && !locked.value ? own.value : []),
  (ownId) => ownWishComment(ownId),
  (row, fresh) => {
    if (fresh && fresh.wish_id !== props.wishId) return
    own.value = own.value.flatMap((i) => (i.id === row.id ? (fresh ? [fresh] : []) : [i]))
    if (editing.value?.id === row.id) {
      if (!fresh || fresh.content_version !== editing.value.content_version)
        editing.value.allowed_actions = []
      else editing.value = fresh
    }
    if (!fresh || fresh.public_visible === false) invalidateRow(row.id)
    if (!fresh || fresh.status !== row.status) emit('refresh')
  },
  (row) => location.tracks(row.id, row.content_version),
)
watch([ownExpanded, locked, () => own.value.map((i) => i.id).join(',')], ownRefresh.start)
function statusLabel(status: string, publicVisible?: boolean) {
  if (status === 'withdrawn') return '已撤回'
  if (status === 'rejected') return '未通过'
  return publicVisible === true ? '已公开' : publicVisible === false ? '未公开' : '状态待确认'
}
function label(item: WishComment) {
  return item.identity?.label || item.author?.nickname || item.author?.display_id || '同学'
}
function isAuthor(item: WishComment) {
  return item.identity?.is_author ?? item.author?.is_author ?? item.kind === 'author_supplement'
}
function ticket() {
  const current = generation
  const epoch = session.getEpoch()
  return () => mounted && visible && generation === current && epoch === session.getEpoch()
}
function checkParent(page: { parent_content_version?: number }) {
  if (
    (page.parent_content_version !== undefined || identities.caps?.wish.read === 1) &&
    page.parent_content_version !== props.contentVersion
  )
    throw Object.assign(new Error('原帖已换版'), { statusCode: 409 })
}
async function refreshOwn(id: string, active: () => boolean) {
  const item = own.value.find((i) => i.id === id)
  if (item) item.allowed_actions = []
  if (editing.value?.id === id) editing.value.allowed_actions = []
  try {
    const fresh = await ownWishComment(id)
    if (!active() || fresh.id !== id || fresh.wish_id !== props.wishId) return
    own.value = own.value.map((i) => (i.id === id && i.version <= fresh.version ? fresh : i))
    if (
      editing.value?.id === id &&
      editing.value.version <= fresh.version &&
      editing.value.content_version === fresh.content_version
    )
      editing.value = fresh
  } catch (failure) {
    if (!active()) return
    if ([401, 403, 404].includes((failure as { statusCode: number }).statusCode)) {
      own.value = own.value.filter((i) => i.id !== id)
      if (editing.value?.id === id) cancel()
    } else failRead('own', '记录暂时不可用')
  }
}
function resumeLocations() {
  const active = ticket()
  return location.locate(
    active,
    (window, focus) => {
      const list = window.section === 'supplements' ? supplements : roots
      list.value = mergePublicComments(list.value, [window.root], (i) => i.published_at)
      if (window.root.reply_count === 0) {
        delete expandedReplies.value[window.root_id]
        delete replies.value[window.root_id]
        if (failedRead.value === window.root_id) startRead()
        return
      }
      if (window.authoritative || window.replies?.length) {
        if (focus) expandedReplies.value[window.root_id] = true
        replies.value[window.root_id] = {
          items: mergePublicComments(
            window.authoritative && !window.replies_after_cursor
              ? []
              : (replies.value[window.root_id]?.items ?? []),
            window.replies ?? [],
            (i) => i.published_at,
          ),
          cursor: window.replies_before_cursor || window.replies_after_cursor || null,
          before: !!window.replies_before_cursor,
          after: window.replies_before_cursor ? window.replies_after_cursor : undefined,
        }
      }
    },
    (id, ok) => {
      if (!ok) invalidateRow(id)
      if (own.value.some((i) => i.id === id) || editing.value?.id === id)
        void refreshOwn(id, active)
      emit('refresh')
    },
    () => composerOpen.value,
  )
}
function invalidateRow(id: string) {
  roots.value = roots.value.filter((i) => i.id !== id)
  supplements.value = supplements.value.filter((i) => i.id !== id)
  delete replies.value[id]
  if (reply.value?.id === id || reply.value?.root_comment_id === id) reply.value = null
  for (const page of Object.values(replies.value))
    page.items = page.items
      .filter((i) => i.id !== id)
      .map((i) => (i.reply_to_comment_id === id ? { ...i, reply_to_label: undefined } : i))
}
async function load() {
  if (!visible || !mounted) return
  const currentRead = ++readGeneration
  const context = ticket()
  const active = () => context() && currentRead === readGeneration
  startRead()
  busy.value = true
  error.value = ''
  try {
    const results = await Promise.all([
      readComments(),
      readComments({ kind: 'author_supplement' }),
      !props.browseOnly && session.getToken()
        ? listOwnWishComments(props.wishId)
        : Promise.resolve({ items: [], next_cursor: null }),
    ])
    if (!active()) return
    checkParent(results[0])
    checkParent(results[1])
    roots.value = results[0].items
    rootCursor.value = results[0].next_cursor
    supplements.value = results[1].items
    supplementCursor.value = results[1].next_cursor
    own.value = results[2].items
    ownCursor.value = results[2].next_cursor
    replies.value = {}
    expandedReplies.value = {}
    if (!props.browseOnly) await resumeLocations()
    if (active() && props.editComment && !props.browseOnly) {
      const id = props.editComment
      try {
        const comment = await ownWishComment(id)
        if (!active()) return
        emit('consumed')
        if (
          comment.id !== id ||
          comment.wish_id !== props.wishId ||
          comment.parent_content_version !== props.contentVersion ||
          !comment.allowed_actions.includes('wishCommentUpdate') ||
          !canWrite.value ||
          pending.value ||
          editing.value ||
          body.value
        ) {
          error.value = '请核对当前评论状态和草稿，再选择修改。'
          return
        }
        busy.value = false
        own.value = [comment, ...own.value.filter((item) => item.id !== id)]
        beginEdit(comment)
      } catch {
        if (active()) error.value = '暂时无法确认这条评论的状态。'
      }
    }
  } catch (failure) {
    if (active() && !revokeOnDenied(failure)) failRead('first', '评论暂不可读取。')
  } finally {
    if (active()) busy.value = false
  }
}
async function more(section: 'comment' | 'author_supplement' | 'own') {
  const cursor =
    section === 'comment'
      ? rootCursor.value
      : section === 'own'
        ? ownCursor.value
        : supplementCursor.value
  if (!visible || !cursor || busy.value) return
  const currentRead = readGeneration
  const context = ticket()
  const active = () => context() && currentRead === readGeneration
  startRead()
  busy.value = true
  try {
    const result =
      section === 'own'
        ? await listOwnWishComments(props.wishId, cursor)
        : await readComments({ kind: section, cursor })
    if (!active()) return
    if (section !== 'own') checkParent(result)
    if (result.next_cursor === cursor) throw new Error('分页已变化')
    const list = section === 'comment' ? roots : section === 'own' ? own : supplements
    list.value =
      section === 'own'
        ? mergeLocated(list.value, result.items)
        : mergePublicComments(list.value, result.items, (item) => item.published_at)
    if (section === 'comment') rootCursor.value = result.next_cursor
    else if (section === 'own') ownCursor.value = result.next_cursor
    else supplementCursor.value = result.next_cursor
  } catch (failure) {
    if (active() && !revokeOnDenied(failure)) failRead(section, '评论分页读取失败。')
  } finally {
    if (active()) busy.value = false
  }
}
function recoverRead() {
  const key = failedRead.value
  if (key === 'first') return load()
  if (key === 'own' || key === 'comment' || key === 'author_supplement') return more(key)
  const root = roots.value.find((item) => item.id === key)
  if (root) return expand(root)
}
async function expand(root: WishComment) {
  if (!visible || busy.value) return
  const currentRead = readGeneration
  const context = ticket()
  const active = () => context() && currentRead === readGeneration
  const previous = replies.value[root.id]
  const previousRoot = roots.value.find((r) => r.id === root.id)
  const current = () =>
    active() &&
    replies.value[root.id] === previous &&
    roots.value.find((r) => r.id === root.id) === previousRoot
  if (previous && !previous.cursor) return
  startRead()
  busy.value = true
  try {
    const result = await readComments({
      root_comment_id: root.id,
      ...(previous?.cursor ? { cursor: previous.cursor } : {}),
    })
    if (!current()) return
    checkParent(result)
    if (previous?.cursor && result.next_cursor === previous.cursor) throw new Error('分页已变化')
    if (!Array.isArray(result.items)) throw new Error('楼内回复格式异常')
    if (!previous && !result.items.length && result.next_cursor == null) {
      // 完整空首屏覆盖根楼旧计数，定位和翻页的空片段不改变总数。
      if (previousRoot) previousRoot.reply_count = 0
      delete expandedReplies.value[root.id]
      delete replies.value[root.id]
      return
    }
    replies.value[root.id] = {
      items: previous?.before
        ? mergeLocated(result.items, previous.items)
        : mergeLocated(previous?.items ?? [], result.items),
      cursor: result.next_cursor ?? previous?.after ?? null,
      before: !!(previous?.before && result.next_cursor),
      after: previous?.before && result.next_cursor ? previous.after : undefined,
    }
  } catch (failure) {
    if (current() && !revokeOnDenied(failure)) failRead(root.id, '楼内回复读取失败。')
  } finally {
    if (active()) busy.value = false
  }
}
async function toggleReplies(root: WishComment) {
  if (!visible || !mounted) return
  if (expandedReplies.value[root.id]) {
    expandedReplies.value[root.id] = false
    return
  }
  if (busy.value && !replies.value[root.id]) return
  expandedReplies.value[root.id] = true
  // 收起只改变可见性，重新展开沿用已读内容和后续游标。
  if (!replies.value[root.id]) await expand(root)
}
function prepareSupplement() {
  if (locked.value) return
  composerOpen.value = true
  kind.value = 'author_supplement'
  reply.value = null
  editing.value = null
  body.value = ''
}
function beginReply(item: WishComment) {
  if (locked.value) return
  composerOpen.value = true
  reply.value = item
  kind.value = 'comment'
  editing.value = null
}
function beginEdit(item: WishComment) {
  if (locked.value) return
  composerOpen.value = true
  editing.value = item
  reply.value = null
  body.value = item.body ?? ''
  if (item.identity_input) choose(item.identity_input)
  kind.value = item.kind
}
function cancel() {
  if (locked.value) return
  composerOpen.value = false
  returningNickname.value = false
  if (recovery.drafts) delete recovery.drafts[props.wishId]
  reply.value = null
  editing.value = null
  body.value = ''
  kind.value = 'comment'
}
async function submit() {
  if (preparing.value || choosing.value) return
  if (!visible || writing.value || pendingControl.value || (!canSubmit.value && !pending.value))
    return
  const resolving = !!pending.value
  error.value = ''
  if (!pending.value) {
    if (!body.value.trim() || Array.from(body.value).length > 500) {
      error.value = '请填写1–500字的评论。'
      return
    }
    const preview = identities.caps?.wish.write ? identities.candidates?.profile_version : undefined
    const current = ticket()
    const ordinary = kind.value === 'comment' && (!editing.value || !!editing.value.identity_input)
    let modern = false
    preparing.value = true
    try {
      modern = await identities.ready('wish', preview, ordinary)
      if (!current() || !canSubmit.value) return
      if (modern && ordinary) {
        const issue = invalid.value || identities.issue(identity.value)
        if (issue) throw new Error(issue)
        if (editing.value && identity.value.mode === 'semi') {
          await identities.confirmEdit(editing.value, preview)
          if (!current() || !canSubmit.value) return
        }
      }
    } catch (e) {
      if (
        current() &&
        editing.value?.identity_input?.mode === 'semi' &&
        editing.value.compared_profile_version !== identities.candidates?.profile_version
      )
        void refreshOwn(editing.value.id, current)
      if (current()) error.value = e instanceof Error ? e.message : '暂时无法确认身份'
      return
    } finally {
      preparing.value = false
    }
    const thread = reply.value
      ? {
          root_comment_id: reply.value.root_comment_id || reply.value.id,
          reply_to_comment_id: reply.value.id,
        }
      : editing.value?.root_comment_id
        ? {
            root_comment_id: editing.value.root_comment_id,
            ...(editing.value.reply_to_comment_id
              ? { reply_to_comment_id: editing.value.reply_to_comment_id }
              : {}),
          }
        : {}
    pending.value = {
      key: interactionKey(),
      reconcile: modern && !!identities.caps?.wish.reconcile,
      id: editing.value?.id,
      version: editing.value?.version,
      input: {
        body: body.value,
        ...(modern && ordinary
          ? { identity: identity.value, expected_profile_version: preview }
          : {}),
        kind: kind.value,
        expected_post_version: props.version,
        expected_comments_epoch: props.commentsEpoch ?? 1,
        ...thread,
      },
    }
  }
  const command = pending.value
  rememberCommand()
  const active = ticket()
  writing.value = true
  try {
    const result = command.id
      ? await updateWishComment(
          command.id,
          { ...command.input, expected_version: command.version! },
          command.key,
          resolving && command.reconcile,
          command.reconcile === false,
        )
      : await createWishComment(
          props.wishId,
          command.input,
          command.key,
          resolving && command.reconcile,
          command.reconcile === false,
        )
    if (!active()) return
    if (command.reconcile && resolving && result?.command_outcome === 'not_accepted') {
      pending.value = null
      rememberCommand()
      if (command.id) editing.value = own.value.find((i) => i.id === command.id) || null
      if (!command.id && command.input.reply_to_comment_id) reply.value = null
      error.value = '原请求未受理，正文已保留，请核对目标后再发送。'
      return
    }
    if (!result?.id || result.wish_id !== props.wishId || (command.id && result.id !== command.id))
      throw new Error('回执不匹配')
    if (!active()) return
    if (command.id) {
      location.stop()
      location.dismiss(command.id)
      invalidateRow(command.id)
    }
    own.value = [result, ...own.value.filter((item) => item.id !== result.id)]
    pending.value = null
    rememberCommand()
    writing.value = false
    cancel()
    uni.hideKeyboard?.()
    if (
      !command.reconcile ||
      (result.accepted_content_version === result.content_version &&
        result.accepted_content_version)
    )
      location.remember(result.id, result.accepted_content_version)
    uni.$emit('app:notice', {
      message: command.input.kind === 'author_supplement' ? '补充已发送' : '评论已发送',
      kind: 'success',
    })
    await resumeLocations()
  } catch (failure) {
    if (!active()) return
    if (resolving && command.reconcile) {
      error.value = '仍未确认，请稍后核实本次发送。'
      return
    }
    if ((failure as { error_code?: string }).error_code === 'VERIFICATION_REQUIRED') {
      if (!resolving) {
        pending.value = null
        rememberCommand()
      }
      error.value = '请先完成学生认证再发表评论。'
      emit('refresh')
      return
    }
    const safetyMessage = contentSafetyMessage(failure)
    if (safetyMessage) {
      pending.value = null
      rememberCommand()
      error.value = safetyMessage
      return
    }
    const status = (failure as { statusCode?: number }).statusCode ?? 0
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      pending.value = null
      rememberCommand()
      if (status === 409) {
        if (command.id) void refreshOwn(command.id, active)
        void identities.refresh()
        error.value = '资料、原帖或评论版本已变化，请核对后再提交。'
        return
      }
      revokeOnDenied(failure)
      error.value = '评论或原帖状态已变化，请核对后重新提交。'
      emit('refresh')
    } else error.value = '评论结果尚未确认，请使用原请求重试。'
  } finally {
    if (active()) writing.value = false
  }
}
async function runControl() {
  if (!visible || writing.value || !pendingControl.value) return
  const command = pendingControl.value
  rememberCommand()
  const active = ticket()
  writing.value = true
  error.value = ''
  try {
    if (command.kind === 'withdraw') await withdrawWishComment(command.comment, command.key)
    else await setWishComments(command.wishId, command.version, command.open, command.key)
    if (!active()) return
    if (command.kind === 'withdraw') {
      location.stop()
      location.dismiss(command.comment.id)
      invalidateRow(command.comment.id)
    }
    pendingControl.value = null
    rememberCommand()
    uni.$emit('app:notice', {
      message:
        command.kind === 'withdraw' ? '评论已撤回' : command.open ? '评论已开放' : '评论已关闭',
      kind: 'success',
    })
    await load()
    emit('refresh')
  } catch (failure) {
    if (!active()) return
    const status = (failure as { statusCode?: number }).statusCode ?? 0
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      pendingControl.value = null
      rememberCommand()
      revokeOnDenied(failure)
      error.value = '评论状态已变化。'
      emit('refresh')
    } else error.value = '操作结果尚未确认，请使用原请求重试。'
  } finally {
    if (active()) writing.value = false
  }
}
async function withdraw(item: WishComment) {
  if (locked.value || !item.allowed_actions.some((a) => /withdraw/i.test(a))) return
  const version = item.version
  const current = ticket()
  const confirm = await uni.showModal({
    title: '撤回这条发言？',
    content:
      '记录 ' +
      item.id.slice(-6) +
      (item.reply_to_label
        ? ' · 回复 ' +
          (Array.from(item.reply_to_label).length > 10
            ? Array.from(item.reply_to_label).slice(0, 10).join('') + '…'
            : item.reply_to_label)
        : '') +
      '\n' +
      (item.body || ''),
    confirmText: '撤回',
  })
  if (
    !current() ||
    !confirm.confirm ||
    locked.value ||
    !own.value.includes(item) ||
    version !== item.version ||
    !item.allowed_actions.some((a) => /withdraw/i.test(a))
  )
    return
  pendingControl.value = { kind: 'withdraw', comment: { ...item }, key: interactionKey() }
  await runControl()
}
async function toggleOpen() {
  if (locked.value || !props.owner) return
  pendingControl.value = {
    kind: 'setting',
    wishId: props.wishId,
    version: props.version,
    open: props.commentsOpen === false,
    key: interactionKey(),
  }
  await runControl()
}
function clear() {
  location.stop()
  startRead()
  generation++
  readGeneration++
  roots.value = []
  supplements.value = []
  own.value = []
  replies.value = {}
  expandedReplies.value = {}
  rootCursor.value = null
  supplementCursor.value = null
  ownCursor.value = null
  pending.value = null
  pendingControl.value = null
  busy.value = false
  writing.value = false
  error.value = ''
  kind.value = 'comment'
  returningNickname.value = false
  composerOpen.value = false
  ownExpanded.value = false
  body.value = ''
  reply.value = null
  editing.value = null
}
// 同账号复核会替换用户对象，只有身份、正文版本或评论设置实际变化时才清空草稿。
watch(
  [
    () => props.wishId,
    () => props.contentVersion,
    () => props.commentsEpoch,
    () => props.browseOnly,
    () => user.user?.id,
    () => session.getEpoch(),
  ],
  () => {
    clear()
    if (visible) {
      restoreCommand()
      if (!props.browseOnly) void identities.refresh()
      const active = ticket()
      // 同一次父组件渲染可能同时更新正文版本和评论设置，等属性更新完成再读一组。
      contextRead = nextTick(async () => {
        if (active()) await load()
      })
    }
  },
  { immediate: true, flush: 'sync' },
)
onHide(() => {
  visible = false
  location.stop()
  if (!openingVerification) {
    if (
      pending.value ||
      pendingControl.value ||
      preparing.value ||
      (!composerOpen.value && !body.value)
    )
      clear()
    else {
      generation++
      busy.value = false
      writing.value = false
      own.value = []
      replies.value = {}
      expandedReplies.value = {}
    }
  }
})
onShow(() => {
  if (visible) return
  visible = true
  openingVerification = false
  restoreCommand()
  void load()
})
onUnmounted(() => {
  mounted = false
  clear()
})
function prepareRefresh() {
  const previous = contextRead
  // 父详情复核后，若版本或账号已变，等待新上下文正在进行的读取。
  return () => (contextRead === previous ? load() : contextRead)
}
defineExpose({ prepareRefresh })
</script>
<template>
  <view class="comment-panel wish-comments" @touchmove="location.interrupt"
    ><CommentFeedback
      :items="location.feedback.value"
      @jump="location.jump"
      @dismiss="location.dismiss" /><text v-if="pending || pendingControl" class="comment-hint"
      >操作结果尚未确认。请使用原请求重试，核实后再进行新操作。</text
    ><button v-if="pendingControl" class="ce-link" :disabled="writing" @click="runControl">
      原请求重试</button
    ><view v-if="supplements.length || (owner && canWrite)" class="supplements"
      ><view class="ce-heading">
        <view class="ce-title" role="heading"
          ><text>作者补充</text><text class="ce-count">{{ supplements.length }}</text></view
        >
        <button
          v-if="owner && canWrite"
          class="ce-link"
          :disabled="locked"
          @click="prepareSupplement"
        >
          补充心愿
        </button> </view
      ><CommentThread
        v-for="(item, index) in supplements"
        :key="item.id"
        :divided="index > 0"
        :comment-id="item.id"
        :avatar="item.avatar_url"
        :tombstone="item.tombstone"
        :highlighted="highlighted === item.id"
        :label="label(item)"
        :tags="item.identity?.tags"
        :author-unverified="item.author_unverified"
        :body="item.body"
        author
        :time="item.published_at"
        @revealed="location.revealed"
      /><button
        v-if="supplementCursor"
        class="ce-link"
        :disabled="busy"
        @click="more('author_supplement')"
      >
        更多补充
      </button></view
    >
    <view class="ce-heading"
      ><view class="ce-title" role="heading"
        ><text>{{ discussion.title }}</text
        ><text v-if="discussion.count != null" class="ce-count">{{ discussion.count }}</text></view
      ><button
        v-if="
          !composerOpen &&
          (pending ||
            (commentOpen && (canWrite || needsVerification || !user.isLoggedIn || browseOnly)))
        "
        class="ce-link ce-write"
        :loading="isPageActionPending('wish-toggle-composer')"
        @click="runPageAction(toggleComposer, 'wish-toggle-composer')"
      >
        {{
          needsVerification
            ? '认证后写评论'
            : pending
              ? '核实本次发送'
              : body || reply || editing || kind === 'author_supplement'
                ? '继续编辑'
                : '写评论'
        }}</button
      ><button v-if="owner && !browseOnly" class="ce-link" :disabled="locked" @click="toggleOpen">
        {{ commentsOpen === false ? '开放评论' : '关闭评论' }}
      </button></view
    ><text v-if="commentsOpen === false" class="ce-meta">评论已关闭，已公开评论仍可阅读。</text
    ><CommentThread
      v-for="item in roots"
      :key="item.id"
      :comment-id="item.id"
      :avatar="item.avatar_url"
      :tombstone="item.tombstone"
      :highlighted="highlighted === item.id"
      :label="label(item)"
      :tags="item.identity?.tags"
      :author-unverified="item.author_unverified"
      :body="item.body"
      :author="isAuthor(item)"
      :can-reply="!!(canWrite && !item.tombstone && item.body && item.status !== 'withdrawn')"
      :reply-disabled="locked"
      :time="item.published_at"
      @reply="beginReply(item)"
      @revealed="location.revealed"
      ><template #actions>
        <CommentActionBar
          :can-expand="canExpandReplies(item.reply_count, replies[item.id]?.items)"
          :expanded="
            !!expandedReplies[item.id] &&
            canExpandReplies(item.reply_count, replies[item.id]?.items)
          "
          :reply-count="item.reply_count"
          :expand-disabled="busy && !expandedReplies[item.id] && !replies[item.id]"
          @toggle="toggleReplies(item)"
        />
      </template>
      <CommentReplies
        managed-retry
        :expanded="
          !!expandedReplies[item.id] && canExpandReplies(item.reply_count, replies[item.id]?.items)
        "
        :loading="busy"
        :has-more="!!replies[item.id]?.cursor"
        :retry="failedRead === item.id"
        @more="expand(item)"
      >
        <CommentThread
          v-for="(child, index) in replies[item.id]?.items ?? []"
          :key="child.id"
          :divided="index > 0"
          nested
          :comment-id="child.id"
          :avatar="child.avatar_url"
          :tombstone="child.tombstone"
          :highlighted="highlighted === child.id"
          :label="label(child)"
          :tags="child.identity?.tags"
          :author-unverified="child.author_unverified"
          :body="child.body"
          :author="isAuthor(child)"
          :time="child.published_at"
          :reply-to="child.reply_to_label"
          :can-reply="!!(canWrite && !item.tombstone && child.body && child.status !== 'withdrawn')"
          :reply-disabled="locked"
          @revealed="location.revealed"
          @reply="beginReply(child)"
        />
      </CommentReplies> </CommentThread
    ><text v-if="!roots.length && !busy && !error && !readError" class="ce-empty">{{
      discussion.empty
    }}</text
    ><button v-if="rootCursor" class="ce-link" :disabled="busy" @click="more('comment')">
      更多评论</button
    ><CommentComposer
      v-if="canSubmit || composerOpen || pending"
      v-model="body"
      :expanded="composerOpen"
      :title="
        editing
          ? '修改我的评论'
          : kind === 'author_supplement'
            ? '补充心愿'
            : reply
              ? `回复 ${label(reply)}`
              : '留下一句鼓励'
      "
      :disabled="locked"
      :editable="canSubmit || !!pending"
      :submit-disabled="writing || preparing || choosing || !!pendingControl"
      :loading="isPageActionPending('wish-comment-submit')"
      :submit-label="
        pending
          ? '核实本次发送'
          : editing
            ? '保存修改'
            : reply
              ? '发送回复'
              : kind === 'author_supplement'
                ? '发送补充'
                : '发送评论'
      "
      :maxlength="-1"
      :focus="composerOpen"
      :can-cancel="!!(body || editing || reply || kind === 'author_supplement') && !pending"
      :cancel-disabled="locked"
      @close="composerOpen = false"
      @submit="runPageAction(submit, 'wish-comment-submit')"
      @cancel="cancel"
    >
      <template #identity>
        <CommentIdentity
          v-if="
            kind === 'comment' &&
            (!editing || editing.identity_input) &&
            identities.caps?.wish.write
          "
          :identity="identity"
          :invalid="invalid"
          caption="本条评论身份"
          :fixed="!!editing"
          :disabled="locked"
          :reopen="returningNickname"
          @choosing="choosing = $event"
          @configure="openNickname"
          @change="choose"
        />
        <text v-else-if="kind === 'author_supplement'" class="comment-hint">沿用心愿署名</text>
      </template>
      <template v-if="editing" #context>
        <text class="record-label"
          >记录 {{ editing.id.slice(-6) }}
          {{ editing.reply_to_label ? '· 回复 ' + editing.reply_to_label : '' }}</text
        >
        <text v-if="editing.profile_nickname_changed" class="comment-hint"
          >资料昵称已变化，请确认本次送审署名</text
        >
      </template>
    </CommentComposer>
    <view v-if="own.length" class="history">
      <button class="ce-link" :aria-expanded="ownExpanded" @click="ownExpanded = !ownExpanded">
        我的评论记录（{{ own.length }}）<view class="chevron" :class="{ up: ownExpanded }" />
      </button>
      <view v-show="ownExpanded">
        <view v-for="item in own" :key="item.id" :data-comment-id="item.id" class="ce-record">
          <view class="ce-record-heading">
            <text class="ce-clip">{{
              item.kind === 'author_supplement'
                ? '作者补充'
                : item.root_comment_id
                  ? '我的回复'
                  : '我的评论'
            }}</text>
            <text class="ce-record-state">{{ statusLabel(item.status, item.public_visible) }}</text>
          </view>
          <view class="ce-record-context">
            <text class="ce-record-reference">记录 {{ item.id.slice(-6) }}</text>
            <text v-if="item.reply_to_label" class="ce-clip ce-record-target"
              >回复 {{ item.reply_to_label }}</text
            >
          </view>
          <text class="ce-record-copy">{{ item.body || '内容暂不可查看' }}</text>
          <view class="ce-record-meta">
            <text v-if="item.identity?.label" class="ce-clip">{{ item.identity.label }}</text>
            <CommentTime
              v-if="item.public_visible && item.published_at"
              :time="item.published_at"
            />
          </view>
          <view v-if="item.status === 'rejected'" class="ce-record-note"
            >你发布的内容含有违规信息</view
          >
          <view class="ce-record-actions">
            <button
              v-if="canWrite && item.allowed_actions.includes('wishCommentUpdate')"
              class="ce-link"
              :disabled="locked"
              @click="beginEdit(item)"
            >
              修改
            </button>
            <button
              v-if="item.allowed_actions.some((action) => /withdraw/i.test(action))"
              class="ce-link"
              :disabled="locked"
              @click="withdraw(item)"
            >
              撤回
            </button>
          </view></view
        >
        <button v-if="ownCursor" class="ce-link" :disabled="busy" @click="more('own')">
          更多本人记录
        </button>
      </view>
    </view>
    <text v-if="browseOnly && (failedRead === 'first' || error)"
      >点击微信的「前往小程序」后可查看评论。</text
    >
    <AppNotice :message="readError" kind="error" floating-only /><AppNotice
      :message="error"
      kind="error"
  /></view>
  <AutomaticRead
    :enabled="!!failedRead && !browseOnly"
    :busy="busy || locked"
    @read="recoverRead()"
  />
</template>
<style scoped lang="scss">
@use '@/styles/comment-panel.scss';
@use '@/styles/comment-link.scss';
@use '@/styles/comment-record.scss';
.record-label,
.comment-hint {
  display: block;
  font-size: 24rpx;
  color: var(--theme-muted);
}
.record-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.supplements {
  background: var(--theme-comment-soft);
  padding: 24rpx;
  border-radius: 28rpx;
  margin: 16rpx 0;
}
.supplements .ce-title {
  font-size: 28rpx;
}
.history {
  border-top: 1px solid var(--theme-comment-line);
  padding: 18rpx 0 24rpx;
}
.history .ce-record {
  background: var(--theme-comment-soft);
  padding: 24rpx;
}
.chevron {
  width: 14rpx;
  height: 14rpx;
  border: solid currentColor;
  border-width: 0 3rpx 3rpx 0;
  transform: rotate(45deg);
  margin-top: -6rpx;
}
.chevron.up {
  transform: rotate(225deg);
  margin-top: 6rpx;
}
</style>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import CommentThread from '@/components/CommentThread.vue'
import CommentActionBar from '@/components/CommentActionBar.vue'
import CommentReplies from '@/components/CommentReplies.vue'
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
import { mergeLocated, useCommentLocation } from '@/composables/use-comment-location'
import { mergePublicComments } from '@/utils/comment-order'
const props = defineProps<{
  wishId: string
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
const emit = defineEmits<{ refresh: [] }>()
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
const ownExpanded = ref(false)
const reply = ref<WishComment | null>(null)
const editing = ref<WishComment | null>(null)
const pending = ref<CommentCommand | null>(null)
const pendingControl = ref<CommentControlCommand | null>(null)
function rememberCommand() {
  recovery.save(props.wishId, { pending: pending.value, control: pendingControl.value })
}
function restoreCommand() {
  const saved = props.browseOnly ? null : recovery.get(props.wishId)
  pending.value = saved?.pending ?? null
  pendingControl.value = saved?.control ?? null
  if (pending.value) {
    body.value = pending.value.input.body
    kind.value = pending.value.input.kind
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
  error.value = '当前评论访问权限已变化，请刷新后核对。'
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
      error.value = '无法打开学生认证，请重试。'
    },
  })
}
async function toggleComposer() {
  if (needsVerification.value) {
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
const locked = computed(() => writing.value || !!pending.value || !!pendingControl.value)
function statusLabel(status: string) {
  const labels: Record<string, string> = {
    published: '已公开',
    pending_scan: '安全扫描中',
    pending_review: '审核中',
    scanning: '扫描中',
    review_pending: '审核中',
    rejected: '你发布的内容含有违规信息',
    withdrawn: '已撤回',
    context_changed: '原帖已变化',
  }
  return labels[status] || '处理中'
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
    roots.value = results[0].items
    rootCursor.value = results[0].next_cursor
    supplements.value = results[1].items
    supplementCursor.value = results[1].next_cursor
    own.value = results[2].items
    ownCursor.value = results[2].next_cursor
    replies.value = {}
    expandedReplies.value = {}
    if (!props.browseOnly)
      await location.locate(active, (window) => {
        const list = window.section === 'supplements' ? supplements : roots
        list.value = mergePublicComments(list.value, [window.root], (item) => item.published_at)
        if (window.replies?.length) {
          expandedReplies.value[window.root_id] = true
          replies.value[window.root_id] = {
            items: window.replies,
            cursor: window.replies_before_cursor || window.replies_after_cursor || null,
            before: !!window.replies_before_cursor,
            after: window.replies_before_cursor ? window.replies_after_cursor : undefined,
          }
        }
      })
  } catch (failure) {
    if (active() && !revokeOnDenied(failure)) failRead('first', '评论暂不可读取，请重试。')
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
    if (active() && !revokeOnDenied(failure)) failRead(section, '评论分页读取失败，请重试。')
  } finally {
    if (active()) busy.value = false
  }
}
async function expand(root: WishComment) {
  if (!visible || busy.value) return
  const currentRead = readGeneration
  const context = ticket()
  const active = () => context() && currentRead === readGeneration
  const previous = replies.value[root.id]
  if (previous && !previous.cursor) return
  startRead()
  busy.value = true
  try {
    const result = await readComments({
      root_comment_id: root.id,
      ...(previous?.cursor ? { cursor: previous.cursor } : {}),
    })
    if (!active()) return
    if (previous?.cursor && result.next_cursor === previous.cursor) throw new Error('分页已变化')
    replies.value[root.id] = {
      items: previous?.before
        ? mergeLocated(result.items, previous.items)
        : mergeLocated(previous?.items ?? [], result.items),
      cursor: result.next_cursor ?? previous?.after ?? null,
      before: !!(previous?.before && result.next_cursor),
      after: previous?.before && result.next_cursor ? previous.after : undefined,
    }
  } catch (failure) {
    if (active() && !revokeOnDenied(failure)) failRead(root.id, '楼内回复读取失败，请重试。')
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
  kind.value = item.kind
}
function cancel() {
  if (locked.value) return
  composerOpen.value = false
  reply.value = null
  editing.value = null
  body.value = ''
  kind.value = 'comment'
}
async function submit() {
  if (!visible || writing.value || pendingControl.value || (!canSubmit.value && !pending.value))
    return
  const resolving = !!pending.value
  error.value = ''
  if (!pending.value) {
    if (!body.value.trim() || Array.from(body.value).length > 500) {
      error.value = '请填写1–500字的评论。'
      return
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
      id: editing.value?.id,
      version: editing.value?.version,
      input: {
        body: body.value,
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
        )
      : await createWishComment(props.wishId, command.input, command.key)
    if (!active()) return
    own.value = [result, ...own.value.filter((item) => item.id !== result.id)]
    pending.value = null
    rememberCommand()
    writing.value = false
    cancel()
    uni.hideKeyboard?.()
    location.remember(result.id)
    uni.$emit('app:notice', { message: '已提交评论，审核通过后公开', kind: 'success' })
    await load()
  } catch (failure) {
    if (!active()) return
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
      revokeOnDenied(failure)
      error.value = '评论或原帖状态已变化，请刷新核对后重新提交。'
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
      error.value = '评论状态已变化，请刷新后核对。'
      emit('refresh')
    } else error.value = '操作结果尚未确认，请使用原请求重试。'
  } finally {
    if (active()) writing.value = false
  }
}
async function withdraw(item: WishComment) {
  if (locked.value) return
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
  if (!openingVerification) clear()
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
  <view class="card wish-comments"
    ><text v-if="pending || pendingControl" class="comment-hint"
      >操作结果尚未确认。请使用原请求重试，核实后再进行新操作。</text
    ><button v-if="pendingControl" :disabled="writing" @click="runControl">原请求重试</button
    ><view class="comment-title"
      ><text class="section-title">聊聊这个心愿</text
      ><button
        v-if="
          pending ||
          (commentOpen && (canWrite || needsVerification || !user.isLoggedIn || browseOnly))
        "
        :loading="isPageActionPending('wish-toggle-composer')"
        @click="runPageAction(toggleComposer, 'wish-toggle-composer')"
      >
        {{ needsVerification ? '认证后写评论' : composerOpen ? '收起输入' : '写评论' }}</button
      ><button v-if="owner && !browseOnly" :disabled="locked" @click="toggleOpen">
        {{ commentsOpen === false ? '开放评论' : '关闭评论' }}
      </button></view
    ><text v-if="commentsOpen === false">评论已关闭，已公开评论仍可阅读。</text
    ><view v-if="supplements.length || (owner && canWrite)" class="supplements"
      ><text class="section-title">作者补充</text
      ><CommentThread
        v-for="item in supplements"
        :key="item.id"
        :comment-id="item.id"
        :highlighted="highlighted === item.id"
        :label="label(item)"
        :author-unverified="item.author_unverified"
        :body="item.body"
        author
        :time="item.published_at"
        @revealed="location.revealed"
      /><button v-if="supplementCursor" :disabled="busy" @click="more('author_supplement')">
        {{ failedRead === 'author_supplement' ? '重试加载更多补充' : '更多补充' }}</button
      ><button v-if="owner && canWrite" :disabled="locked" @click="prepareSupplement">
        ＋ 补充信息
      </button></view
    ><CommentThread
      v-for="item in roots"
      :key="item.id"
      :comment-id="item.id"
      :highlighted="highlighted === item.id"
      :label="label(item)"
      :author-unverified="item.author_unverified"
      :body="item.body"
      :author="isAuthor(item)"
      :time="item.published_at"
      @revealed="location.revealed"
      ><template #actions>
        <CommentActionBar
          :can-reply="!!(canWrite && item.body && item.status !== 'withdrawn')"
          :reply-disabled="locked"
          :can-expand="!!(item.reply_count || replies[item.id])"
          :expanded="!!expandedReplies[item.id]"
          :reply-count="item.reply_count || replies[item.id]?.items.length"
          :expand-disabled="busy && !expandedReplies[item.id] && !replies[item.id]"
          @reply="beginReply(item)"
          @toggle="toggleReplies(item)"
        />
      </template>
      <CommentReplies
        :expanded="!!expandedReplies[item.id]"
        :loading="busy"
        :has-more="!!replies[item.id]?.cursor"
        :retry="failedRead === item.id"
        @more="expand(item)"
      >
        <CommentThread
          v-for="child in replies[item.id]?.items ?? []"
          :key="child.id"
          nested
          :comment-id="child.id"
          :highlighted="highlighted === child.id"
          :label="label(child)"
          :author-unverified="child.author_unverified"
          :body="child.body"
          :author="isAuthor(child)"
          :time="child.published_at"
          :reply-to="child.reply_to_label"
          @revealed="location.revealed"
          ><template #actions>
            <CommentActionBar
              :can-reply="!!(canWrite && child.body && child.status !== 'withdrawn')"
              :reply-disabled="locked"
              @reply="beginReply(child)"
            /> </template
        ></CommentThread>
      </CommentReplies> </CommentThread
    ><text v-if="!roots.length && !busy && !error && !readError">还没有公开评论，来聊聊吧。</text
    ><button v-if="rootCursor" :disabled="busy" @click="more('comment')">
      {{ failedRead === 'comment' ? '重试加载更多评论' : '更多评论' }}</button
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
      :submit-disabled="writing || !!pendingControl"
      :loading="isPageActionPending('wish-comment-submit')"
      :submit-label="pending ? '核实原请求' : editing ? '保存修改' : '发送'"
      :maxlength="500"
      :focus="composerOpen"
      :can-cancel="!!(editing || reply || kind === 'author_supplement')"
      :cancel-disabled="locked"
      @close="composerOpen = false"
      @submit="runPageAction(submit, 'wish-comment-submit')"
      @cancel="cancel" />
    <button
      v-if="own.length"
      class="own-toggle"
      :aria-expanded="ownExpanded"
      @click="ownExpanded = !ownExpanded"
    >
      我的评论记录（{{ own.length }}）{{ ownExpanded ? '收起' : '查看' }}</button
    ><view v-if="own.length" v-show="ownExpanded" class="own-comments"
      ><text class="section-title">我的评论记录</text
      ><view v-for="item in own" :key="item.id" class="own-comment"
        ><text
          >{{ item.kind === 'author_supplement' ? '作者补充' : '评论' }} ·
          {{ statusLabel(item.status) }}</text
        ><text>{{ item.body || '内容暂不可查看' }}</text
        ><view class="own-actions"
          ><button
            v-if="canWrite && item.allowed_actions.includes('wishCommentUpdate')"
            :disabled="locked"
            @click="beginEdit(item)"
          >
            修改</button
          ><button
            v-if="item.allowed_actions.some((action) => /withdraw/i.test(action))"
            :disabled="locked"
            @click="withdraw(item)"
          >
            撤回
          </button></view
        ></view
      ><button v-if="ownCursor" :disabled="busy" @click="more('own')">
        {{ failedRead === 'own' ? '重试加载更多记录' : '更多本人记录' }}
      </button></view
    ><text v-if="browseOnly && (failedRead === 'first' || error)"
      >点击微信的「前往小程序」后可查看评论。</text
    >
    <button
      v-else-if="(failedRead === 'first' || error) && !pending"
      :disabled="busy"
      @click="load"
    >
      刷新评论</button
    ><AppNotice :message="readError" kind="error" floating-only /><AppNotice
      :message="error"
      kind="error"
  /></view>
</template>
<style scoped>
.comment-hint {
  color: var(--theme-muted);
  font-size: 24rpx;
}
.wish-comments {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}
.comment-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.comment-title button,
.own-actions button {
  margin: 0;
  padding: 4rpx 16rpx;
  min-height: 52rpx;
  font-size: 24rpx;
  border: 0;
  background: transparent;
  color: var(--theme-teal);
}
.own-comment {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
  padding: 20rpx;
  background: var(--theme-canvas);
  border-radius: 18rpx;
}
.own-comments {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}
.own-comment {
  font-size: 25rpx;
}
.own-actions {
  display: flex;
  gap: 16rpx;
}
.supplements {
  border-bottom: 2rpx solid var(--theme-line);
  padding-bottom: 24rpx;
}
.own-comments[hidden] {
  display: none !important;
}
</style>

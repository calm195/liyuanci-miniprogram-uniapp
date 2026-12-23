<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { ref, computed, watch, nextTick, getCurrentInstance } from 'vue'
import { useBoxScope } from '@/composables/use-box-scope'
import { useTaskBoxCommands } from '@/stores/task-box-commands'
import { useUserStore } from '@/stores/user'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useLogin } from '@/composables/use-login'
import {
  readTasks,
  runBoxCommand,
  boxFailure,
  refused,
  type BoxCommand,
  type BoxAction,
} from '@/api/task-box'
import { openBoxPlaza } from '@/utils/navigation'
import TaskBoxPrivateCard from '@/components/TaskBoxPrivateCard.vue'
import TaskBoxProgress from '@/components/TaskBoxProgress.vue'
import { cardColor, combineRows, revealed, collecting, submissionLabel } from '@/utils/task-box'
import { displayTime } from '@/utils/time'
import type { BoxReceipt, BoxDetail, BoxTask } from '@/types/task-box'
import TaskBoxAction from '@/components/TaskBoxAction.vue'
import TaskBoxSubmission from '@/components/TaskBoxSubmission.vue'
import TaskBoxImages from '@/components/TaskBoxImages.vue'

const props = defineProps<{
  wishId: string
  eventId: string
  version: number
  title: string
  owner: boolean
  focus: string
  focusReply?: string
  submission?: string
  compose: boolean
  anonymous: boolean
  commentsOpen: boolean
}>()
const emit = defineEmits<{
  changed: []
  consumed: []
  picking: [value: boolean]
  located: [id: string]
}>()
const user = useUserStore()
const commands = useTaskBoxCommands()
const policy = useContentPublishingPolicyStore()
const { requestLogin } = useLogin()
const result = ref<BoxDetail>()
const event = computed(() => result.value?.event)
const opened = computed(() => revealed(event.value?.phase))
const hasMore = computed(
  () =>
    !!result.value &&
    (opened.value
      ? result.value.page * result.value.page_size < result.value.total
      : !!result.value.has_more),
)
const privateEditor = ref<{ open: (record: BoxReceipt) => Promise<void> }>()
const remaining = ref(0)
const countdown = computed(() => {
  const n = remaining.value
  return n > 0
    ? [
        Math.floor(n / 86400) + ' 天',
        (Math.floor(n / 3600) % 24) + ' 时',
        (Math.floor(n / 60) % 60) + ' 分',
        (n % 60) + ' 秒',
      ].join(' ')
    : '正在核实开盒状态…'
})
const summary = computed(() => ({
  task_count: result.value?.task_count,
  completed_count: result.value?.completed_count,
  card_kinds: opened.value
    ? result.value?.items.filter((row) => row.status === 'approved').map((row) => row.kind)
    : result.value?.sealed_cards?.map((row) => row.kind),
}))
function schedule(until: number, current: () => boolean) {
  const start = globalThis.performance?.now() ?? 0
  let elapsed = 0
  function tick() {
    if (!current()) return
    const delta = until - elapsed
    remaining.value = Math.max(0, Math.ceil(delta / 1000))
    if (delta <= 0) {
      result.value = undefined
      dialog.value = undefined
      void refresh().then(() => {
        if (opened.value) emit('changed')
      })
      return
    }
    const wait = Math.min(1000, delta)
    timer = globalThis.setTimeout(() => {
      elapsed = Math.max(elapsed + wait, (globalThis.performance?.now() ?? 0) - start)
      tick()
    }, wait)
  }
  tick()
}
const busy = ref(false)
const picking = ref(false)
const writing = ref(false)
const readingError = ref('')
const actionError = ref('')
const pending = computed(() =>
  !props.anonymous && user.validated ? commands.pending[props.wishId] : undefined,
)
const locked = computed(() => busy.value || writing.value || !!pending.value)
const dialog = ref<{ action: BoxAction; target: BoxReceipt; text: string; initial: string }>()
const component = getCurrentInstance()?.proxy
let run = 0
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
let focused = false
const scope = useBoxScope(refresh, clear, () => picking.value)
function clear() {
  run++
  globalThis.clearTimeout(timer)
  if (picking.value) setPicking(false)
  result.value = undefined
  dialog.value = undefined
  focused = false
  busy.value = false
  writing.value = false
  readingError.value = ''
  actionError.value = ''
}
function setPicking(value: boolean) {
  picking.value = value
  emit('picking', value)
}
function focusRow() {
  if (focused) return
  if (props.submission && !props.anonymous && !props.owner && user.validated) {
    const receipt = result.value?.mine.find((row) => row.id === props.submission)
    if (!receipt) {
      readingError.value = '这次投递暂不可查看。'
      return
    }
    scrollToRow('#submission-' + receipt.id)
    return
  }
  if (!props.focus || !opened.value) return
  const target = result.value?.items.find((item) => item.id === props.focus)
  if (!target) {
    if (!hasMore.value) readingError.value = '原任务暂不可查看。'
    return
  }
  const reply = props.focusReply
  if (
    (reply && !target.replies.some((item) => item.id === reply)) ||
    (!reply && target.status !== 'approved')
  ) {
    readingError.value = '原任务或回复暂不可查看。'
    return
  }
  scrollToRow(reply ? '#task-reply-' + reply : '#task-' + props.focus, target)
}
function scrollToRow(selector: string, target?: BoxTask) {
  if (!component) return
  const active = scope.active()
  void nextTick(() => {
    if (!active()) return
    const query = uni.createSelectorQuery().in(component)
    let top: number | undefined
    let currentTop = 0
    query.select(selector).boundingClientRect((rect) => {
      if (rect && !Array.isArray(rect)) top = rect.top
    })
    query.selectViewport().scrollOffset((rect) => {
      if (rect && !Array.isArray(rect)) currentTop = rect.scrollTop ?? 0
    })
    query.exec(() => {
      if (active() && top !== undefined && (!target || result.value?.items.includes(target))) {
        focused = true
        uni.pageScrollTo({ scrollTop: Math.max(0, currentTop + top - 32), duration: 180 })
        if (target) emit('located', target.id)
      }
    })
  })
}
async function load(more: boolean) {
  if (
    !scope.visible() ||
    writing.value ||
    picking.value ||
    (more && (!hasMore.value || busy.value))
  )
    return
  const active = scope.active()
  const ticket = ++run
  const current = () => active() && ticket === run
  const before = result.value
  let page = more && before ? before.page + 1 : 1
  busy.value = true
  readingError.value = ''
  try {
    let items = more ? (before?.items ?? []) : []
    do {
      const data = await readTasks(
        props.wishId,
        props.eventId,
        props.owner,
        page,
        props.anonymous,
        more ? before?.list_version : undefined,
      )
      if (!current()) return
      if (before && revealed(before.event.phase) && !revealed(data.event.phase))
        throw new Error('请重新核实开盒状态。')
      if (
        more &&
        (data.event.phase !== before?.event.phase || data.list_version !== before?.list_version)
      ) {
        await refresh()
        return
      }
      items = combineRows(items, data.items)
      globalThis.clearTimeout(timer)
      if (more && data.sealed_cards)
        data.sealed_cards = [...(before?.sealed_cards || []), ...data.sealed_cards]
      result.value = { ...data, items }
      if (!revealed(data.event.phase)) {
        const until = Date.parse(data.event.opens_at) - Date.parse(data.event.server_time)
        if (until > 0)
          schedule(
            until,
            () => active() && result.value?.event.id === data.event.id && !opened.value,
          )
        break
      }
      if (
        !props.focus ||
        focused ||
        !hasMore.value ||
        !data.items.length ||
        items.some((t) => t.id === props.focus)
      )
        break
      page++
    } while (current())
    if (before && before.event.phase !== event.value?.phase) emit('changed')
    if (dialog.value && !targetStillVisible(dialog.value.target)) {
      dialog.value = undefined
      actionError.value = '原内容已变化，请重新选择。'
    }
    focusRow()
  } catch (e) {
    if (!current()) return
    if (more && Number((e as { statusCode?: number }).statusCode) === 409) {
      await refresh()
      return
    }
    if (!more || [401, 403, 404, 410].includes(Number((e as { statusCode?: number }).statusCode))) {
      dialog.value = undefined
      result.value = undefined
    }
    readingError.value = boxFailure(e)
  } finally {
    if (current()) busy.value = false
  }
}
async function refresh() {
  await load(false)
}
// 评论区位于任务盒下方，首次读取稳定之前滚动会落在尚未展开的任务列表内。
const settled = computed(() => !busy.value && (!!result.value || !!readingError.value))
defineExpose({ refresh, settled })
watch(
  () => [props.owner, props.wishId, props.eventId, props.anonymous],
  () => {
    clear()
    void refresh()
  },
)
function changed() {
  emit('changed')
  void refresh()
}
function close() {
  if (writing.value) return
  dialog.value = undefined
  actionError.value = ''
}
function begin(action: BoxAction, target: BoxReceipt, text: string, initial = '') {
  if (locked.value || props.anonymous || dialog.value) return
  requestLogin(() => {
    if (locked.value || !user.validated || !scope.visible()) return
    if (['reply', 'edit', 'feedback'].includes(action)) {
      if (user.user?.penalty_notice) {
        actionError.value = '请先查看账号提醒。'
        return
      }
      if (policy.requiresVerification('comment') && user.user?.verification !== 'verified') {
        uni.navigateTo({ url: '/pages/verification/index' })
        return
      }
    }
    if (!targetStillVisible(target)) return
    actionError.value = ''
    dialog.value = { action, target, text, initial }
  })
}
// 操作期间重读列表后不能把一份反馈交给另一条同文任务或另一个正文版本。
function targetStillVisible(target: BoxReceipt) {
  const same = (item?: BoxReceipt) => item?.id === target.id && item?.version === target.version
  return (
    !!result.value?.items.some(
      (item) =>
        (item.status === 'approved' && (same(item) || same(item.feedback))) ||
        item.replies.some(same),
    ) ||
    !!result.value?.mine.some(
      (item) => same(item) && (!opened.value || item.id === props.submission),
    )
  )
}
function feedback(row: BoxTask) {
  begin('feedback', row, row.body, row.feedback?.status === 'rejected' ? row.feedback.body : '')
}
async function submit(command: BoxCommand) {
  if (locked.value || !dialog.value || !targetStillVisible(dialog.value.target)) {
    close()
    actionError.value = '内容已变化，请重新核对。'
    return
  }
  if (!commands.save(props.wishId, command)) return
  await retry()
}
async function retry() {
  const cmd = pending.value
  if (!cmd || writing.value || props.anonymous) return
  const active = scope.active()
  writing.value = true
  actionError.value = ''
  try {
    const receipt = await runBoxCommand(cmd)
    if (!active()) return
    commands.forget(props.wishId, cmd.key)
    dialog.value = undefined
    uni.$emit('app:notice', {
      message:
        receipt.status === 'withdrawn'
          ? '已撤回。'
          : cmd.url.endsWith('/report')
            ? '举报已提交。'
            : '已提交审核。',
      kind: 'success',
    })
    writing.value = false
    changed()
  } catch (e) {
    if (!active()) return
    if (refused(e)) {
      commands.forget(props.wishId, cmd.key)
      actionError.value = boxFailure(e)
      if ([403, 404, 409, 410].includes(Number((e as { statusCode?: number }).statusCode))) {
        dialog.value = undefined
        writing.value = false
        changed()
      }
    } else {
      dialog.value = undefined
      actionError.value = '操作结果尚未确认，请核实原请求。'
    }
  } finally {
    if (active()) writing.value = false
  }
}
</script>
<template>
  <view class="task-box">
    <view v-if="event" class="stage">
      <view class="heading">
        <view class="heading-copy">
          <text class="ui-section-title">{{
            opened ? '任务已揭晓' : collecting(event) ? '任务封存中' : '已停止收集'
          }}</text>
          <text class="ui-copy">{{ event.name }} · {{ displayTime(event.opens_at) }} 开盒</text>
        </view>
        <image
          mode="aspectFit"
          :src="opened ? '/static/illustrations/open-box.svg' : '/static/illustrations/box.svg'"
        />
      </view>
      <TaskBoxProgress v-if="result" :data="summary" :opened="opened" />
      <template v-if="!opened">
        <text class="countdown" :aria-label="'开盒时间' + displayTime(event.opens_at)">{{
          countdown
        }}</text>
        <text class="ui-meta">通过审核后展示卡片类别与称呼，开盒时揭晓任务内容。</text>
        <view v-if="result?.sealed_cards?.length" class="sealed-list">
          <view
            v-for="(card, index) in result.sealed_cards"
            :key="index"
            class="sealed-card"
            :style="{ borderLeftColor: cardColor(card.kind) }"
          >
            <text class="ui-copy">{{ card.kind }}</text>
            <text class="ui-meta">{{ card.label }}</text>
          </view>
        </view>
        <text v-else-if="result?.task_count && !result.sealed_cards" class="ui-meta"
          >卡面信息待核实</text
        >
        <text v-if="result?.legacy_sealed_count" class="ui-meta"
          >另有 {{ result.legacy_sealed_count }} 张按原规则封存</text
        >
        <button
          v-if="hasMore"
          class="ui-button"
          :disabled="busy"
          :loading="isPageActionPending('box-sealed-more')"
          @click="runPageAction(() => load(true), 'box-sealed-more')"
        >
          查看更多卡片
        </button>
        <button v-if="owner && !anonymous" class="ui-button" @click="openBoxPlaza(event.id)">
          去广场给别人挂一张
        </button>
      </template>
      <TaskBoxPrivateCard
        v-if="!anonymous && !owner && user.validated"
        ref="privateEditor"
        :wish-id="wishId"
        :event="event"
        :locked="locked"
        @changed="changed"
        @withdraw="begin('withdraw', $event, '本次投递')"
      />
      <TaskBoxSubmission
        v-if="!anonymous"
        :event="event"
        :wish-id="wishId"
        :owner="owner"
        :title="title"
        :version="version"
        :compose="compose"
        :remaining="result?.quota?.remaining"
        @refresh="refresh"
        @changed="changed"
        @consumed="emit('consumed')"
      />
      <template
        v-if="
          result &&
          (!opened || submission) &&
          !anonymous &&
          !owner &&
          user.validated &&
          result.mine.length
        "
      >
        <text class="ui-section-title">我的投递</text>
        <template v-for="(record, i) in result.mine" :key="record.id"
          ><view
            v-if="!opened || record.id === submission"
            :id="'submission-' + record.id"
            class="my-entry"
            :class="{ focused: record.id === submission }"
          >
            <text class="ui-copy"
              >第 {{ result.mine.length - i }} 次 · {{ submissionLabel(record.status) }}</text
            >
            <button
              v-if="!opened && record.sealed_preview_version === 1 && record.status === 'submitted'"
              class="ui-link"
              :disabled="locked"
              @click="privateEditor?.open(record)"
            >
              查看我的卡
            </button>
            <button
              v-if="submissionLabel(record.status) === '已提交'"
              class="ui-link"
              :disabled="locked"
              @click="begin('withdraw', record, '第 ' + (result.mine.length - i) + ' 次投递')"
            >
              撤回
            </button>
          </view></template
        >
      </template>
    </view>
    <view v-if="pending">
      <button
        class="ui-button"
        :disabled="writing"
        :loading="isPageActionPending('box-retry-action')"
        @click="runPageAction(retry, 'box-retry-action')"
      >
        核实本次操作
      </button>
    </view>
    <AppNotice v-if="!dialog" :message="actionError" :kind="pending ? 'uncertain' : 'error'" />
    <template v-if="opened && result">
      <text v-if="!result.items.length && !busy" class="ui-state"
        >暂无可见任务，仍可参与下方讨论。</text
      >
      <view
        v-for="item in result.items"
        :id="'task-' + item.id"
        :key="item.id"
        class="box-card"
        :class="{ focused: item.id === focus }"
      >
        <text v-if="item.status === 'withdrawn'" class="ui-meta">这条任务已撤回</text>
        <template v-else>
          <view class="row">
            <text class="badge" :style="{ borderLeft: '6rpx solid ' + cardColor(item.kind) }">{{
              item.kind
            }}</text>
            <text class="ui-meta">{{ item.label || '匿名同学' }}</text>
            <text v-if="item.feedback?.status === 'approved'" class="badge done">已完成</text>
          </view>
          <text class="task-body">{{ item.body }}</text>
          <view v-if="item.feedback" class="box-feedback">
            <text class="ui-section-title">{{
              item.feedback.status === 'approved'
                ? '愿主反馈'
                : item.feedback.status === 'rejected'
                  ? '反馈未通过'
                  : '反馈待审'
            }}</text>
            <text class="ui-copy">{{ item.feedback.body }}</text>
            <text v-if="item.feedback.reason && owner" class="ui-copy">{{
              item.feedback.reason
            }}</text>
            <TaskBoxImages
              v-if="item.feedback.image_ids.length"
              :feedback="item.feedback"
              :anonymous="anonymous"
            />
            <view v-if="!anonymous" class="row">
              <button
                v-if="owner && item.feedback.status !== 'rejected'"
                class="ui-link"
                :disabled="locked"
                @click="begin('withdrawFeedback', item.feedback, item.feedback.body)"
              >
                撤回反馈
              </button>
              <button
                v-else-if="!owner && item.feedback.status === 'approved'"
                class="ui-link"
                :disabled="locked"
                @click="begin('report', item.feedback, item.feedback.body)"
              >
                举报反馈
              </button>
            </view>
          </view>
          <view v-if="!anonymous" class="row">
            <button
              v-if="owner && (!item.feedback || item.feedback.status === 'rejected')"
              class="box-primary"
              :disabled="locked"
              @click="feedback(item)"
            >
              {{ item.feedback ? '修改重提' : '反馈完成' }}
            </button>
            <button
              v-if="commentsOpen"
              class="ui-link"
              :disabled="locked"
              @click="begin('reply', item, item.body)"
            >
              回复
            </button>
            <button
              v-if="item.mine && commentsOpen"
              class="ui-link"
              :disabled="locked"
              @click="begin('edit', item, item.body, item.body)"
            >
              修改
            </button>
            <button
              v-if="item.mine"
              class="ui-link"
              :disabled="locked"
              @click="begin('withdraw', item, item.body)"
            >
              撤回
            </button>
            <button
              v-else
              class="ui-link"
              :disabled="locked"
              @click="begin('report', item, item.body)"
            >
              举报
            </button>
          </view>
        </template>
        <view
          v-for="reply in item.replies"
          :id="'task-reply-' + reply.id"
          :key="reply.id"
          class="reply"
          :class="{ focused: reply.id === focusReply }"
        >
          <text class="ui-copy">{{ reply.label || '匿名同学' }}：{{ reply.body }}</text>
          <button
            v-if="!anonymous && reply.mine"
            class="ui-link"
            :disabled="locked"
            @click="begin('withdrawReply', reply, reply.body)"
          >
            撤回回复
          </button>
          <button
            v-else-if="item.status === 'approved' && !anonymous && !reply.mine"
            class="ui-link"
            :disabled="locked"
            @click="begin('report', reply, reply.body)"
          >
            举报
          </button>
        </view>
      </view>
      <button
        v-if="hasMore"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('box-more')"
        @click="runPageAction(() => load(true), 'box-more')"
      >
        更多任务
      </button>
    </template>
    <text v-if="busy" class="ui-state">正在核对开盒状态…</text>
    <view v-if="readingError">
      <text class="ui-copy">{{ readingError }}</text>
    </view>
    <TaskBoxAction
      v-if="dialog"
      :action="dialog.action"
      :owner="owner"
      :target="dialog.target"
      :text="dialog.text"
      :initial="dialog.initial"
      :busy="writing"
      :error="actionError"
      @picking="setPicking"
      @close="close"
      @submit="submit"
    />
  </view>
  <AutomaticRead :enabled="!!readingError" :busy="locked || !!dialog" @read="refresh()" />
</template>
<style scoped>
.task-box {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  margin: 24rpx 0;
  overflow-wrap: anywhere;
}
.stage,
.box-card {
  padding: 28rpx;
  border-radius: 30rpx;
  display: flex;
  flex-direction: column;
  gap: 18rpx;
  background: var(--theme-surface);
}
.stage {
  background: var(--theme-mint);
}
.heading,
.my-entry,
.reply,
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.heading image {
  flex: none;
  width: 130rpx;
  height: 106rpx;
}
.heading-copy {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.row {
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 12rpx 24rpx;
}
.task-box .ui-link,
.task-box .box-primary {
  font-size: 26rpx;
  margin: 0;
  min-height: 52rpx;
  padding: 0;
  width: auto;
}
.task-box .box-primary {
  background: var(--theme-brand);
  color: var(--theme-on-brand);
  border-radius: 40rpx;
  padding: 10rpx 26rpx;
}
.task-body {
  font-size: 32rpx;
  font-weight: 550;
  line-height: 1.65;
  white-space: pre-wrap;
}
.badge {
  color: var(--theme-teal);
  background: var(--theme-mint);
  padding: 6rpx 16rpx;
  border-radius: 40rpx;
  font-size: 24rpx;
}
.done {
  margin-left: auto;
  font-weight: 700;
}
.box-feedback {
  background: var(--theme-mint);
  padding: 22rpx;
  border-radius: 22rpx;
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}
.focused {
  border: 3rpx solid var(--theme-teal);
}
.reply {
  border-top: 1px solid var(--theme-line);
  padding-top: 12rpx;
}
.reply text {
  flex: 1;
  min-width: 0;
}
.sealed-list {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.sealed-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8rpx;
  padding: 18rpx 20rpx;
  border-radius: 18rpx;
  background: var(--theme-surface);
  border-left: 8rpx solid;
  overflow-wrap: anywhere;
}
.countdown {
  font-weight: 650;
  letter-spacing: 1rpx;
  color: var(--theme-teal);
  font-variant-numeric: tabular-nums;
}
</style>

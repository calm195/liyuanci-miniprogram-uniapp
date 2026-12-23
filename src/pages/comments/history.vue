<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { ref, computed, watch, nextTick } from 'vue'
import {
  onLoad,
  onShow,
  onHide,
  onUnload,
  onPullDownRefresh,
  onReachBottom,
} from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LoginLink from '@/components/LoginLink.vue'
import {
  getCommentHistory,
  historyLabels,
  historyStatuses,
  type HistoryRow,
  type HistoryFilter,
} from '@/api/comments'
import { withdrawWishComment } from '@/api/interactions'
import { withdrawGuideComment } from '@/api/guides'
import { callWhisper } from '@/api/whispers'
import { withdrawLearningComment } from '@/api/learning-comments'
import { locateFromHistory } from '@/composables/use-comment-location'
import { session } from '@/utils/session'
import { useLoginRefresh } from '@/composables/use-login'
import { RequestError } from '@/utils/request'
import { resourceCommandKey } from '@/utils/resources'
import { displayTime } from '@/utils/time'
import { learningLink } from '@/utils/learning'

const filter = ref<HistoryFilter>('all')
const filters = Object.keys(historyLabels) as HistoryFilter[]
const rows = ref<HistoryRow[]>([])
const status = ref<Awaited<ReturnType<typeof getCommentHistory>>['sources']>({})
const sourceNotes = computed(() =>
  Object.entries(status.value).flatMap(([s, v]) =>
    v && v !== 'ok'
      ? [
          historyLabels[s as HistoryFilter] +
            { disabled: '暂未开放', forbidden: '暂无查看权限', unavailable: '暂时无法读取' }[v],
        ]
      : [],
  ),
)
const signedIn = computed(() => session.getEpoch() >= 0 && !!session.getToken())
const loading = ref(false),
  writing = ref(false),
  ready = ref(false),
  error = ref(''),
  notice = ref(''),
  focus = ref('')
const cursor = ref<string | null>(null)
const seen = new Set<string>()
const rowId = (r: HistoryRow) => r.source + '-' + r.id
type Command = Pick<HistoryRow, 'id' | 'source' | 'version'> & { targetId: string; key: string }
const pending = ref<Command | null>(null)
const locked = computed(() => writing.value || loading.value)
let visible = false,
  generation = 0
onLoad((query) => {
  const source = query?.source
  if (typeof source === 'string' && filters.includes(source as HistoryFilter))
    filter.value = source as HistoryFilter
  if (filter.value !== 'all' && typeof query?.id === 'string' && /^[a-f0-9-]{36}$/i.test(query.id))
    focus.value = filter.value + '-' + query.id
})
function clear() {
  generation++
  rows.value = []
  cursor.value = null
  status.value = {}
  seen.clear()
  loading.value = ready.value = writing.value = false
  error.value = notice.value = ''
}
async function load(more = false) {
  if (!visible || !signedIn.value || writing.value || (more && (loading.value || !cursor.value)))
    return
  if (!more) clear()
  const run = ++generation,
    active = () => visible && run === generation && signedIn.value
  loading.value = true
  error.value = ''
  try {
    do {
      const page = await getCommentHistory(filter.value, cursor.value || undefined)
      if (!active()) return
      if (page.next_cursor && seen.has(page.next_cursor)) throw new Error('游标重复')
      if (page.next_cursor) seen.add(page.next_cursor)
      status.value = page.sources
      const result = new Map(
        rows.value.filter((r) => page.sources[r.source] === 'ok').map((r) => [rowId(r), r]),
      )
      for (const row of page.items) result.set(rowId(row), row)
      rows.value = Array.from(result.values())
      cursor.value = page.next_cursor
      ready.value = true
      if (!focus.value || more) break
      if (result.has(focus.value)) {
        await nextTick()
        if (active()) uni.pageScrollTo({ selector: '#history-' + focus.value, duration: 0 })
        break
      }
      if (!cursor.value) {
        notice.value = '暂时无法定位这条评论。'
        break
      }
    } while (active())
  } catch (e) {
    if (!active()) return
    if (e instanceof RequestError && [401, 403].includes(e.statusCode)) clear()
    error.value = '评论暂时无法读取。'
  } finally {
    if (active()) loading.value = false
  }
}
function change(source: HistoryFilter) {
  if (source === filter.value || writing.value) return
  filter.value = source
  focus.value = ''
  clear()
  void load()
}
function open(row: HistoryRow, action: 'locate' | 'edit' | 'resubmit') {
  const { source, id, target: t } = row
  if (!t || locked.value || !rows.value.includes(row) || !row.allowed_actions.includes(action))
    return
  let url = '',
    cancel: (() => void) | undefined
  if (source === 'wish' && t.task_box_entry_id) {
    if (action !== 'locate') return
    const task = t.task_box_entry_id
    url =
      '/pages/wish-detail/index?id=' +
      encodeURIComponent(t.id) +
      '&task=' +
      encodeURIComponent(task) +
      (id === task ? '' : '&taskReply=' + encodeURIComponent(id))
  } else if (source === 'course' || source === 'offering') {
    url = learningLink('course', {
      id: t.id,
      scope: source,
      offering_id: t.offering_id,
      resubmit: action === 'resubmit' ? id : undefined,
    })
  } else {
    if (action === 'locate') cancel = locateFromHistory(source, t.id, id, t.content_version)
    if (source === 'wish')
      url =
        '/pages/wish-detail/index?id=' +
        t.id +
        '&section=comments' +
        (action === 'edit' ? '&editComment=' + id : '')
    if (source === 'whisper')
      url =
        '/pages/whispers/detail?id=' +
        t.id +
        (action === 'edit'
          ? '&compose=1&commentId=' +
            id +
            '&rootId=' +
            (t.root_id || '') +
            '&replyId=' +
            (t.reply_to_id || '')
          : '')
    if (source === 'guide') url = '/pages/guides/detail?id=' + t.id
  }
  const current = generation
  uni.navigateTo({
    url,
    fail: () => {
      cancel?.()
      if (current === generation) error.value = '暂时无法打开原内容，请稍后查看。'
    },
  })
}
// 受限原帖会遮盖撤回状态。只认本次成功命令的同一记录、递增版本及已清空的本人动作。
function checkWithdrawal(
  command: Command,
  result: {
    id: string
    version: number
    status: string
    command_outcome?: string
    allowed_actions: readonly string[]
  },
) {
  const hidden =
    result.status === 'privacy_hold' ||
    (command.source === 'whisper' && ['isolated', 'restricted'].includes(result.status))
  if (
    result.id !== command.id ||
    result.command_outcome === 'not_accepted' ||
    !Number.isSafeInteger(result.version) ||
    result.version <= command.version ||
    (result.status !== 'withdrawn' && !hidden) ||
    !Array.isArray(result.allowed_actions) ||
    result.allowed_actions.length
  )
    throw new Error('回执异常')
}
async function withdraw(row?: HistoryRow) {
  if (locked.value || !signedIn.value || !visible) return
  const run = generation
  const owner = session.getEpoch()
  if (row) {
    if (pending.value || !rows.value.includes(row) || !row.allowed_actions.includes('withdraw'))
      return
    const result = await uni.showModal({
      title: '撤回这条发言？',
      content: row.body || '撤回后将不再公开。',
      confirmText: '撤回',
    })
    if (
      !result.confirm ||
      run !== generation ||
      locked.value ||
      pending.value ||
      !rows.value.includes(row)
    )
      return
    pending.value = {
      source: row.source,
      id: row.id,
      version: row.version,
      targetId: row.target?.id || '',
      key: resourceCommandKey(),
    }
  }
  const command = pending.value
  if (!command) return
  writing.value = true
  error.value = notice.value = ''
  const { id, source, version, targetId, key } = command
  try {
    if (source === 'wish') {
      const result = await withdrawWishComment({ id, version }, key)
      checkWithdrawal(command, result)
    } else if (source === 'whisper') {
      const result = await callWhisper('whisperCommentWithdraw', {
        path: { comment_id: id },
        data: { expected_version: version },
        key,
      })
      checkWithdrawal(command, result)
    } else if (source === 'guide') await withdrawGuideComment(targetId, id, key)
    else await withdrawLearningComment(id, version, key, source)
    if (run !== generation) return
    pending.value = null
    writing.value = false
    await load()
    if (visible && signedIn.value && owner === session.getEpoch()) notice.value = '发言已撤回。'
  } catch (e) {
    if (run !== generation) return
    if (
      e instanceof RequestError &&
      e.businessError &&
      e.statusCode >= 400 &&
      e.statusCode < 500 &&
      ![408, 429].includes(e.statusCode)
    ) {
      pending.value = null
      writing.value = false
      await load()
      if (visible && signedIn.value && owner === session.getEpoch())
        notice.value = '记录或权限已变化，请核对最新状态。'
    } else error.value = '撤回结果尚未确认，请核实原请求。'
  } finally {
    if (run === generation) writing.value = false
  }
}
function hide() {
  visible = false
  clear()
}
onShow(() => {
  visible = true
  void load()
})
onHide(hide)
onUnload(hide)
onReachBottom(() => void load(true))
watch(
  () => session.getEpoch(),
  () => {
    clear()
    pending.value = null
    focus.value = ''
  },
  { flush: 'sync' },
)
useLoginRefresh(() => load())
onPullDownRefresh(async () => {
  try {
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage responsive-padding>
    <view class="history-tabs">
      <button
        v-for="key in filters"
        :key="key"
        class="ui-button"
        :class="{ 'ui-button-primary': filter === key }"
        :aria-pressed="filter === key"
        :disabled="writing"
        @click="change(key)"
      >
        {{ historyLabels[key] }}
      </button>
    </view>
    <LoginLink v-if="!signedIn" class="ui-link">登录后查看我的评论</LoginLink>
    <template v-else>
      <navigator
        v-if="filter === 'wish' || filter === 'all'"
        class="ui-link"
        url="/pages/task-box/mine?role=sender"
        >封存中的投递请到「我的任务盒」查看 ›</navigator
      >
      <view v-if="sourceNotes.length || error || pending" class="ui-section ui-stack">
        <text v-for="note in sourceNotes" :key="note" class="ui-copy">{{ note }}</text>
        <AppNotice :message="error" kind="error" />
        <button v-if="pending" class="ui-link" :disabled="locked" @click="withdraw()">
          核实上次撤回
        </button>
        <AutomaticRead
          scope="comments/history"
          :enabled="!!(error || sourceNotes.length)"
          :busy="!!locked"
          @read="load()"
        />
      </view>
      <AppNotice :message="notice" kind="info" />
      <view
        v-for="row in rows"
        :id="'history-' + rowId(row)"
        :key="rowId(row)"
        class="ui-section ui-stack"
        :class="{ 'history-focused': focus === rowId(row) }"
      >
        <view class="history-line"
          ><text
            >{{ historyLabels[row.source]
            }}{{
              row.target?.task_box_entry_id
                ? row.target.task_box_entry_id === row.id
                  ? ' · 任务'
                  : ' · 任务回复'
                : row.kind === 'reply'
                  ? ' · 回复'
                  : row.kind === 'supplement'
                    ? ' · 作者补充'
                    : row.source === 'whisper'
                      ? ' · 暖评'
                      : ''
            }}</text
          ><text class="history-status">{{ historyStatuses[row.status] }}</text></view
        >
        <view v-if="row.target" class="history-meta"
          >{{ row.target.title
          }}<text v-if="row.target.teacher_name">
            · {{ row.target.teacher_name }} · {{ row.target.college_name }}</text
          ></view
        >
        <text
          v-if="row.body && !['removed', 'unavailable', 'withdrawn'].includes(row.status)"
          class="ui-copy"
          >{{ row.body }}</text
        >
        <text v-if="row.reason && row.status === 'rejected'" class="ui-copy"
          >原因 · {{ row.reason }}</text
        >
        <text class="history-meta">首次提交 · {{ displayTime(row.submitted_at) }}</text>
        <view class="history-actions">
          <button
            v-if="row.target && row.allowed_actions.includes('locate')"
            class="ui-link"
            :disabled="locked"
            @click="open(row, 'locate')"
          >
            {{
              row.source === 'course'
                ? '查看课程'
                : row.source === 'offering'
                  ? '查看任课'
                  : '定位原文'
            }}
          </button>
          <button
            v-if="row.target && row.allowed_actions.includes('edit')"
            class="ui-link"
            :disabled="locked"
            @click="open(row, 'edit')"
          >
            修改
          </button>
          <button
            v-if="row.target && row.allowed_actions.includes('resubmit')"
            class="ui-link"
            :disabled="locked"
            @click="open(row, 'resubmit')"
          >
            修改后重提
          </button>
          <button
            v-if="
              row.allowed_actions.includes('withdraw') && (row.source !== 'guide' || row.target)
            "
            class="ui-link"
            :disabled="locked || !!pending"
            @click="withdraw(row)"
          >
            撤回
          </button>
        </view>
      </view>
      <text v-if="loading" class="ui-state">正在读取评论…</text>
      <text v-else-if="ready && !error && !sourceNotes.length && !rows.length" class="ui-state"
        >暂无评论</text
      >
      <button v-if="cursor && !error" class="ui-button" :disabled="locked" @click="load(true)">
        加载更多
      </button>
    </template>
  </AppPage>
</template>
<style scoped>
.history-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12rpx;
  margin-bottom: 24rpx;
}
.history-tabs button {
  font-size: 26rpx;
  width: 100%;
  padding: 12rpx 4rpx;
  line-height: 1.5;
}
.history-line,
.history-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 20rpx;
  align-items: center;
  justify-content: space-between;
}
.history-actions {
  justify-content: flex-end;
}
.history-actions:empty {
  display: none;
}
.history-status {
  color: var(--theme-teal);
  font-size: 26rpx;
}
.history-meta {
  color: var(--theme-muted);
  font-size: 24rpx;
  overflow-wrap: anywhere;
}
.history-focused {
  box-shadow: inset 0 0 0 3rpx var(--theme-teal);
}
</style>

<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, ref, watch, nextTick } from 'vue'
import {
  onLoad,
  onHide,
  onPullDownRefresh,
  onShow,
  onUnload,
  onPageScroll,
} from '@dcloudio/uni-app'
import ResourceContribution from '@/components/ResourceContribution.vue'
import {
  listSubmissionGroups,
  listGroupSubmissions,
  type EventGroup,
  type EventSubmission,
} from '@/api/events'
import AppPage from '@/components/AppPage.vue'
import AppNotice from '@/components/AppNotice.vue'
import LoginLink from '@/components/LoginLink.vue'
import PageHeading from '@/components/PageHeading.vue'
import { submissionStatus } from '@/utils/event-submissions'
import { isFinalSubmissionFailure, useEventSubmissions } from '@/stores/event-submissions'
import { session } from '@/utils/session'
import { displayTime } from '@/utils/time'

const resources = ref(true)
const qrRevision = ref(0)
const groups = ref<EventGroup[]>([])
const current = ref<EventGroup | null>(null)
const groupCursor = ref<string>()
const items = ref<EventSubmission[]>([])
onLoad((query) => {
  // 历史活动链接未带页签。个人中心明确传 resources，保留旧链接直达。
  resources.value = query?.tab === 'resources'
})
const cursor = ref<string>()
const ready = ref(false)
const busy = ref(false)
const error = ref('')
const epoch = computed(() => session.getEpoch())
const signedIn = computed(() => !!(epoch.value >= 0 && session.getToken()))
const submissions = useEventSubmissions()
const pending = computed(() =>
  Object.entries(submissions.drafts).filter(([, draft]) => draft.command),
)
let generation = 0
let visible = false
let scroll = 0,
  groupsTop = 0
onPageScroll((event) => {
  if (visible && ready.value) scroll = event.scrollTop
})
async function restoreTop(top: number, run: number) {
  await nextTick()
  if (visible && generation === run) uni.pageScrollTo({ scrollTop: top, duration: 0 })
}
// 从回执返回时重取此前已读页，保留位置，同时刷新服务端更正的处理结果。
async function readPages<T>(
  read: (cursor?: string) => Promise<{ items: T[]; next_cursor?: string | null }>,
  existing: T[],
  identify: (item: T) => string,
  run: number,
  append: boolean,
  restore: boolean,
) {
  const merged = new Map((append ? existing : []).map((item) => [identify(item), item]))
  let next = append ? cursor.value : undefined
  const seen = new Set<string>()
  do {
    const page = await read(next)
    if (run !== generation) return null
    for (const item of page.items) merged.set(identify(item), item)
    next = page.next_cursor || undefined
    if (next && seen.has(next)) throw new Error('投稿分页位置已变化。')
    if (next) seen.add(next)
  } while (restore && next && merged.size < existing.length)
  cursor.value = next
  return Array.from(merged.values())
}

async function load(append = false, restore = false) {
  if (!visible || resources.value || !signedIn.value || (append && (busy.value || !cursor.value)))
    return
  const run = ++generation
  busy.value = true
  error.value = ''
  try {
    const selected = current.value
    const top = scroll
    if (selected) {
      const result = await readPages(
        (cursor) => listGroupSubmissions(selected, cursor),
        items.value,
        (row) => row.id,
        run,
        append,
        restore,
      )
      if (!result || run !== generation) return
      items.value = result
    } else {
      const result = await readPages(
        listSubmissionGroups,
        groups.value,
        (row) => row.event_id,
        run,
        append,
        restore,
      )
      if (!result || run !== generation) return
      groups.value = result
      groupCursor.value = cursor.value
    }
    ready.value = true
    if (restore) await restoreTop(top, run)
  } catch {
    if (run === generation) error.value = '暂时无法读取活动投稿，请重试。'
  } finally {
    if (run === generation) busy.value = false
  }
}

async function verify(id: string) {
  const account = epoch.value
  try {
    if (!(await submissions.verify(id)) || account !== epoch.value || !visible) return
    await load()
    if (account === epoch.value && visible)
      uni.$emit('app:notice', { message: '已取回投稿回执。', kind: 'success' })
  } catch (failure) {
    if (account !== epoch.value || !visible) return
    const final = isFinalSubmissionFailure(failure)
    uni.$emit('app:notice', {
      message: final
        ? '未能取回回执，请查看当前活动的收件状态。'
        : '投稿结果仍待确认，请再试一次。',
      kind: final ? 'error' : 'uncertain',
    })
  }
}

function reset() {
  generation++
  groupsTop = scroll = 0
  groups.value = []
  items.value = []
  current.value = null
  groupCursor.value = cursor.value = undefined
  busy.value = ready.value = false
  error.value = ''
}
function switchTab(qr: boolean) {
  if (qr === resources.value) return
  resources.value = qr
  reset()
  if (!qr) void load()
}
async function enterGroup(group: EventGroup) {
  if (!visible || !groups.value.includes(group) || busy.value) return
  groupsTop = scroll
  scroll = 0
  current.value = group
  items.value = []
  ready.value = false
  cursor.value = undefined
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  await load()
}
function leaveGroup() {
  generation++
  current.value = null
  items.value = []
  cursor.value = groupCursor.value
  error.value = ''
  busy.value = false
  ready.value = true
  scroll = groupsTop
  void load(false, true)
}
watch(
  epoch,
  () => {
    reset()
    void load()
  },
  { flush: 'sync' },
)
onShow(() => {
  visible = true
  qrRevision.value++
  void load(false, ready.value)
})
function hide() {
  visible = false
  generation++
  busy.value = false
}
onHide(hide)
onUnload(hide)
onPullDownRefresh(async () => {
  try {
    if (resources.value) qrRevision.value++
    else await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage responsive-padding>
    <PageHeading title="我的资料投稿" />
    <view class="submission-tabs">
      <button class="ui-button" :class="{ selected: resources }" @click="switchTab(true)">
        资料投稿
      </button>
      <button class="ui-button" :class="{ selected: !resources }" @click="switchTab(false)">
        活动投稿
      </button>
    </view>
    <ResourceContribution v-if="resources" :key="qrRevision" open embedded />
    <LoginLink v-else-if="!signedIn">登录后查看活动投稿</LoginLink>
    <template v-else>
      <template v-if="!current">
        <view v-for="[id, draft] in pending" :key="id" class="ui-section">
          <text class="ui-section-title">{{ draft.command?.data.title }}</text>
          <text v-if="draft.eventTitle" class="ui-copy">{{ draft.eventTitle }}</text>
          <button
            class="ui-button"
            :disabled="draft.sending"
            :loading="isPageActionPending('submission-verify:' + id)"
            @click="runPageAction(() => verify(id), 'submission-verify:' + id)"
          >
            核实上次提交
          </button>
        </view>
        <button
          v-for="group in groups"
          :key="group.event_id"
          class="ui-section submission-group"
          :loading="isPageActionPending('event-group-' + group.event_id)"
          @click="runPageAction(() => enterGroup(group), 'event-group-' + group.event_id)"
        >
          <view class="submission-line"
            ><text class="ui-section-title submission-title">{{ group.event_title_at_accept }}</text
            ><text class="ui-copy">{{ group.count }} 份稿件 ›</text></view
          >
          <text class="ui-meta"
            >最近受理 {{ displayTime(group.accepted_at) }} ·
            {{ submissionStatus[group.status] }}</text
          >
        </button>
      </template>
      <view v-else class="submission-line">
        <button class="ui-link" @click="leaveGroup">‹ 所有活动</button>
        <text class="ui-section-title submission-title">{{ current.event_title_at_accept }}</text>
      </view>
      <navigator
        v-for="item in items"
        :key="item.id"
        class="ui-section"
        :url="'/pages/events/receipt?id=' + encodeURIComponent(item.id)"
      >
        <view class="submission-line">
          <text class="ui-section-title submission-title">{{ item.title }}</text>
          <text class="category-pill submission-status">{{ submissionStatus[item.status] }}</text>
        </view>
        <text class="ui-copy">{{ item.event_title_at_accept }}</text>
        <text class="ui-meta">回执编号 · {{ item.receipt_no }}</text>
        <text class="ui-meta">{{ displayTime(item.accepted_at) }}</text>
      </navigator>
      <text v-if="ready && !(current ? items.length : groups.length)" class="ui-state"
        >暂无已受理投稿。</text
      >
      <text v-if="busy && !ready" class="ui-state">正在读取活动投稿…</text>
      <AppNotice :message="error" kind="error" />
      <AutomaticRead
        scope="events/mine"
        :enabled="!!(error && !cursor)"
        :busy="!!busy"
        @read="load(false)"
      /><button
        v-if="cursor"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('mine-submissions-more')"
        @click="runPageAction(() => load(!!cursor), 'mine-submissions-more')"
      >
        加载下一页
      </button>
    </template>
  </AppPage>
</template>
<style scoped>
.submission-tabs {
  display: flex;
  gap: 12rpx;
  margin-bottom: 24rpx;
}
.submission-tabs .ui-button {
  flex: 1;
}
.submission-tabs .selected {
  color: var(--theme-teal);
  background: var(--theme-mint);
  border-color: var(--theme-teal);
}
.submission-group {
  text-align: left;
  width: 100%;
  line-height: 1.6;
}
.submission-group::after {
  border: none;
}

.submission-line {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
}
.submission-title {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.submission-status {
  flex: none;
  white-space: nowrap;
}
</style>

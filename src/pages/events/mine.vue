<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app'
import { listMyEventSubmissions, type EventSubmission } from '@/api/events'
import AppPage from '@/components/AppPage.vue'
import AppNotice from '@/components/AppNotice.vue'
import LoginLink from '@/components/LoginLink.vue'
import PageHeading from '@/components/PageHeading.vue'
import { submissionStatus } from '@/utils/event-submissions'
import { isFinalSubmissionFailure, useEventSubmissions } from '@/stores/event-submissions'
import { session } from '@/utils/session'
import { displayTime } from '@/utils/time'

const items = ref<EventSubmission[]>([])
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

async function load(append = false) {
  if (!visible || !signedIn.value || (append && (busy.value || !cursor.value))) return
  const run = ++generation
  busy.value = true
  error.value = ''
  try {
    const page = await listMyEventSubmissions(append ? cursor.value : undefined)
    if (run !== generation) return
    if (append && page.next_cursor === cursor.value) throw new Error('分页位置未更新')
    const merged = new Map((append ? items.value : []).map((item) => [item.id, item]))
    for (const item of page.items) merged.set(item.id, item)
    items.value = [...merged.values()]
    cursor.value = page.next_cursor || undefined
    ready.value = true
  } catch {
    if (run === generation) error.value = '暂时无法读取我的投稿，请重试。'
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

watch(
  epoch,
  () => {
    generation++
    items.value = []
    cursor.value = undefined
    ready.value = false
    busy.value = false
    error.value = ''
    void load()
  },
  { flush: 'sync' },
)
onShow(() => {
  visible = true
  void load()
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
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage responsive-padding>
    <PageHeading title="我的投稿" />
    <LoginLink v-if="!signedIn">登录后查看我的投稿</LoginLink>
    <template v-else>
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
        <text class="ui-meta">{{ displayTime(item.accepted_at) }}</text>
      </navigator>
      <text v-if="ready && !items.length" class="ui-state">暂无已受理投稿。</text>
      <text v-if="busy && !ready" class="ui-state">正在读取我的投稿…</text>
      <AppNotice :message="error" kind="error" />
      <button
        v-if="cursor || error"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('mine-submissions-more')"
        @click="runPageAction(() => load(!!cursor), 'mine-submissions-more')"
      >
        {{ cursor ? '加载下一页' : '重新读取' }}
      </button>
    </template>
  </AppPage>
</template>
<style scoped>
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

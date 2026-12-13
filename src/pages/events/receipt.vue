<script setup lang="ts">
import { ref, watch } from 'vue'
import { onHide, onLoad, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app'
import { getMyEventSubmission, type EventSubmission } from '@/api/events'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import { submissionStatus } from '@/utils/event-submissions'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { displayTime } from '@/utils/time'

const id = ref('')
const receipt = ref<EventSubmission>()
const error = ref('')
let visible = false
let generation = 0

async function load() {
  if (!visible) return
  const run = ++generation
  receipt.value = undefined
  error.value = ''
  if (!session.getToken()) {
    error.value = '登录后可查看本人的投稿回执。'
    return
  }
  if (!id.value) {
    error.value = '回执链接不完整。'
    return
  }
  try {
    const result = await getMyEventSubmission(id.value)
    if (run === generation) receipt.value = result
  } catch (failure) {
    if (run !== generation) return
    error.value =
      failure instanceof RequestError && [403, 404].includes(failure.statusCode)
        ? '投稿回执暂时不可见。'
        : '暂时无法读取回执，请重试。'
  }
}

watch(
  () => session.getEpoch(),
  () => {
    receipt.value = undefined
    generation++
    void load()
  },
  { flush: 'sync' },
)
onLoad((query) => (id.value = query?.id || ''))
onShow(() => {
  visible = true
  void load()
})
function hide() {
  visible = false
  generation++
  receipt.value = undefined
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
    <PageHeading title="投稿回执" />
    <view v-if="receipt" class="ui-section receipt">
      <text class="ui-meta">{{ receipt.event_title_at_accept }}</text>
      <text class="ui-section-title">{{ receipt.title }}</text>
      <text class="category-pill">{{ submissionStatus[receipt.status] }}</text>
      <text class="ui-copy receipt-body">{{ receipt.body }}</text>
      <text class="ui-copy">回执号 {{ receipt.receipt_no }}</text>
      <text class="ui-copy">受理时间 {{ displayTime(receipt.accepted_at) }}</text>
    </view>
    <view v-else class="ui-section">
      <text class="ui-copy">{{ error || '正在读取回执…' }}</text>
      <button
        v-if="error"
        class="ui-button"
        :loading="isPageActionPending('event-receipt-retry')"
        @click="runPageAction(load, 'event-receipt-retry')"
      >
        重新读取
      </button>
    </view>
  </AppPage>
</template>
<style scoped>
.receipt {
  word-break: break-word;
  overflow-wrap: anywhere;
}
.receipt-body {
  white-space: pre-wrap;
}
</style>

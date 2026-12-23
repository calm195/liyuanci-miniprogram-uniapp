<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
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
const reading = ref(false)
const retryable = ref(false)
let visible = false
let generation = 0

async function load() {
  if (!visible) return
  const run = ++generation
  receipt.value = undefined
  retryable.value = false
  reading.value = false
  error.value = ''
  if (!session.getToken()) {
    error.value = '登录后可查看本人的投稿回执。'
    return
  }
  if (!id.value) {
    error.value = '回执链接不完整。'
    return
  }
  reading.value = true
  try {
    const result = await getMyEventSubmission(id.value)
    if (run === generation) receipt.value = result
  } catch (failure) {
    if (run !== generation) return
    retryable.value = !(
      failure instanceof RequestError && [400, 401, 403, 404, 410].includes(failure.statusCode)
    )
    error.value = retryable.value ? '暂时无法读取回执，请稍后查看。' : '投稿回执暂时不可见。'
  } finally {
    if (run === generation) reading.value = false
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
      <AutomaticRead scope="events/receipt" :enabled="retryable" :busy="reading" @read="load()" />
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

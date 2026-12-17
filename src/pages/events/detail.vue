<script setup lang="ts">
import AppNotice from '@/components/AppNotice.vue'
import { computed, ref, watch } from 'vue'
import { onHide, onLoad, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LoginLink from '@/components/LoginLink.vue'
import PageHeading from '@/components/PageHeading.vue'
import { getCollectionEvent, getExternalTarget, type CollectionEvent } from '@/api/events'
import { isFinalSubmissionFailure, useEventSubmissions } from '@/stores/event-submissions'
import { externalHost } from '@/utils/event-destination'
import { RequestError } from '@/utils/request'
import { resourceCommandKey } from '@/utils/resources'
import { session } from '@/utils/session'
import { displayTime } from '@/utils/time'

const id = ref('')
const event = ref<CollectionEvent>()
const loading = ref(false)
const error = ref('')
const showing = ref(false)
const store = useEventSubmissions()
const signedIn = computed(() => {
  session.getEpoch()
  return !!session.getToken()
})
const draft = computed(() => (id.value && signedIn.value ? store.draftFor(id.value) : undefined))
const phase = computed(() => {
  const activity = event.value
  if (!activity || activity.mode === 'info') return ''
  if (activity.phase === 'upcoming') return '征集尚未开始'
  if (activity.phase === 'closed') return '征集已结束'
  if (activity.phase === 'paused') return '站内征集暂停收件'
  if (activity.phase === 'unavailable') return '征集渠道暂时不可用'
  return '征集中'
})
let generation = 0

function notify(message: string, kind: 'info' | 'error' | 'success' | 'uncertain' = 'info') {
  if (showing.value) uni.$emit('app:notice', { message, kind })
}

async function refresh() {
  if (!id.value || !showing.value) return
  const run = ++generation
  loading.value = true
  error.value = ''
  try {
    const fresh = await getCollectionEvent(id.value)
    if (run === generation) event.value = fresh
  } catch (failure) {
    if (run !== generation) return
    event.value = undefined
    error.value =
      failure instanceof RequestError && failure.statusCode === 404
        ? '活动暂时不可见。'
        : '暂时无法读取活动，请重试。'
  } finally {
    if (run === generation) loading.value = false
  }
}

async function submit() {
  const activity = id.value
  const form = draft.value
  if (!form || form.sending) return
  if (!form.command) {
    if (!event.value?.can_submit) return
    const title = form.title.trim()
    const body = form.body.trim()
    if (!title || !body) {
      notify('请填写投稿标题和正文。', 'error')
      return
    }
    form.command = { key: resourceCommandKey(), data: { title, body } }
    form.eventTitle = event.value.title
  }
  const current = session.getEpoch()
  try {
    if (await store.verify(activity)) notify('投稿已受理，可在我的资料投稿中查看进度。', 'success')
  } catch (failure) {
    if (current !== session.getEpoch()) return
    if (isFinalSubmissionFailure(failure)) {
      await refresh()
      notify(
        !event.value?.can_submit ? '当前已停止站内收件，可查看最新活动说明。' : failure.message,
        'error',
      )
    } else if (!form.command) notify('未能发送稿件，请稍后再试。', 'error')
  }
}

async function openExternal() {
  const epoch = session.getEpoch()
  const activity = id.value
  const active = () => epoch === session.getEpoch() && showing.value && activity === id.value
  try {
    const fresh = await getExternalTarget(activity)
    if (!active()) return
    event.value = fresh
    const host = externalHost(fresh.external_url)
    if (fresh.mode !== 'external' || !host) {
      notify('外部征集渠道已更新，请查看活动说明。')
      return
    }
    const choice = await uni.showModal({
      title: '前往外部征集',
      content: `将打开 ${host}\n${fresh.external_url}`,
      confirmText: '前往',
    })
    if (!choice.confirm || !active()) return
    await uni.navigateTo({
      url:
        '/pages/events/external?id=' + encodeURIComponent(activity) + '&version=' + fresh.version,
    })
  } catch {
    if (!active()) return
    await refresh()
    notify('外部征集渠道暂时无法打开，请重试。', 'error')
  }
}

watch(
  () => session.getEpoch(),
  () => {
    event.value = undefined
    void refresh()
  },
  { flush: 'sync' },
)
onLoad((query) => {
  id.value = query?.id || ''
  if (!id.value) error.value = '活动链接不完整。'
})
onShow(() => {
  showing.value = true
  void refresh()
})
function hide() {
  showing.value = false
  generation++
}
onHide(hide)
onUnload(hide)
onPullDownRefresh(async () => {
  try {
    await refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>

<template>
  <AppPage responsive-padding>
    <PageHeading :title="event?.title || '活动征集'" />
    <view v-if="event" class="ui-section">
      <text v-if="phase" class="category-pill">{{ phase }}</text>
      <text class="ui-copy event-intro">{{ event.intro }}</text>
      <text class="ui-meta">
        {{ displayTime(event.opens_at) }} 至 {{ displayTime(event.closes_at) }}
      </text>
      <button
        v-if="event.mode === 'external' && event.phase === 'open' && event.external_url"
        class="ui-button ui-button-primary"
        :loading="isPageActionPending('event-external')"
        @click="runPageAction(openExternal, 'event-external')"
      >
        前往外部征集 ›
      </button>
      <LoginLink v-if="event.can_submit && !signedIn" primary>登录后投稿</LoginLink>
    </view>
    <view v-if="draft?.receipt" class="ui-section">
      <text class="ui-section-title">投稿已受理</text>
      <text class="ui-copy">回执号 {{ draft.receipt.receipt_no }}</text>
      <navigator
        class="ui-link"
        :url="'/pages/events/receipt?id=' + encodeURIComponent(draft.receipt.id)"
        >查看回执 ›</navigator
      >
      <button v-if="event?.can_submit" class="ui-button" @click="store.reset(id)">继续投稿</button>
    </view>
    <view v-else-if="draft && (event?.can_submit || draft.command)" class="ui-section event-form">
      <text class="ui-section-title">站内投稿</text>
      <input
        v-model="draft.title"
        class="ui-input"
        placeholder="稿件标题"
        aria-label="稿件标题"
        :maxlength="-1"
        :disabled="!!draft.command"
      />
      <textarea
        v-model="draft.body"
        class="ui-input"
        placeholder="投稿正文"
        aria-label="投稿正文"
        :maxlength="-1"
        :disabled="!!draft.command"
      />
      <AppNotice :message="draft.failureMessage" kind="uncertain" />
      <text v-if="draft.command && draft.failureMessage" class="ui-copy">
        核实会用原内容再次提交，同一份投稿只受理一次。
      </text>
      <button
        class="ui-button ui-button-primary"
        :loading="isPageActionPending('event-submit')"
        :disabled="draft.sending"
        @click="runPageAction(submit, 'event-submit')"
      >
        {{ draft.command ? '核实本次投稿' : '提交稿件' }}
      </button>
    </view>
    <text v-if="loading && !event" class="ui-state">正在读取活动…</text>
    <view v-if="error" class="ui-section">
      <AppNotice :message="error" kind="error" />
      <button
        class="ui-button"
        :loading="isPageActionPending('event-refresh')"
        @click="runPageAction(refresh, 'event-refresh')"
      >
        重新读取
      </button>
    </view>
  </AppPage>
</template>

<style scoped>
.event-intro {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.event-form {
  display: grid;
  gap: 12rpx;
}
.event-form textarea {
  min-height: 240rpx;
}
</style>

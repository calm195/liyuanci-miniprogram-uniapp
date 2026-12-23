<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, getCurrentInstance, ref, watch } from 'vue'
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import { readFeedback, submitFeedback, type FeedbackDetail } from '@/api/feedback'
import { useLogin } from '@/composables/use-login'
import { useUserStore } from '@/stores/user'
import { pageTicket } from '@/utils/page-scope'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { displayFriendly } from '@/utils/time'

const user = useUserStore()
const { requestLogin } = useLogin()
const instance = getCurrentInstance()
const body = ref('')
const count = computed(() => Array.from(body.value.trim()).length)
const target = ref('')
const replyMode = ref(false)
const detail = ref<FeedbackDetail | null>(null)
const pending = ref<{ body: string; key: string } | null>(null)
const working = ref(false)
const submitted = ref(false)
const error = ref('')
let visible = false
let generation = 0
type ReplyChannel = { emit: (event: string, id: string) => void }
let channel: ReplyChannel | undefined
const ticket = () =>
  pageTicket(
    () => visible,
    () => generation,
    () => session.getEpoch(),
    () => user.user?.id,
  )

function clear() {
  generation++
  body.value = ''
  detail.value = null
  pending.value = null
  working.value = false
  submitted.value = false
  error.value = ''
}

async function loadReply() {
  if (working.value || !replyMode.value || !session.getToken()) return
  const active = ticket()
  working.value = true
  detail.value = null
  error.value = ''
  try {
    const data = await readFeedback(target.value)
    if (!active()) return
    if (data.id !== target.value || data.status !== 'resolved' || !data.reply?.trim())
      throw new Error('反馈回复暂不可查看。')
    detail.value = data
    channel?.emit('feedbackReplyViewed', data.id)
  } catch {
    if (active()) error.value = '反馈回复暂不可查看，请重试。'
  } finally {
    if (active()) working.value = false
  }
}

async function send() {
  if (working.value || replyMode.value) return
  if (!user.validated || !session.getToken()) {
    const draft = body.value
    requestLogin(() => {
      body.value = draft
      return send()
    })
    return
  }
  if (!pending.value) {
    if (count.value < 1 || count.value > 500) {
      error.value = '请输入 1–500 个字符。'
      return
    }
    pending.value = {
      body: body.value.trim(),
      key: `feedback-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    }
  }
  const active = ticket()
  working.value = true
  error.value = ''
  try {
    const result = await submitFeedback(pending.value.body, pending.value.key)
    if (!active()) return
    if (!result.id || !['pending', 'resolved'].includes(result.status))
      throw new Error('反馈回执暂未确认。')
    pending.value = null
    body.value = ''
    submitted.value = true
  } catch (failure) {
    if (!active()) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
      pending.value = null
      error.value = status === 403 ? '当前账号暂不可提交反馈。' : '反馈未受理，请核对输入后重试。'
    } else error.value = '结果尚未确认，已保留原内容。请使用原请求重试，避免重复提交。'
  } finally {
    if (active()) working.value = false
  }
}

onLoad((query) => {
  replyMode.value = query?.id !== undefined
  target.value = typeof query?.id === 'string' ? query.id : ''
  if (replyMode.value) {
    const proxy = instance?.proxy as { getOpenerEventChannel?: () => ReplyChannel } | null
    channel = proxy?.getOpenerEventChannel?.()
    uni.setNavigationBarTitle({ title: '反馈回复' })
  }
})
onShow(() => {
  visible = true
  if (replyMode.value && target.value) void loadReply()
})
function leave() {
  visible = false
  clear()
}
onHide(leave)
onUnload(leave)
watch([() => session.getEpoch(), () => user.user?.id], clear, { flush: 'sync' })
</script>

<template>
  <AppPage responsive-padding hide-entry-guide>
    <PageHeading :title="replyMode ? '反馈回复' : '反馈建议'" />
    <view v-if="replyMode" class="ui-section feedback-panel">
      <template v-if="detail">
        <text class="ui-meta">{{ displayFriendly(detail.resolved_at || detail.created_at) }}</text>
        <text class="ui-section-title">运营回复</text>
        <text class="ui-copy feedback-text">{{ detail.reply }}</text>
        <text class="ui-section-title">我的反馈</text>
        <text class="ui-copy feedback-text">{{ detail.body }}</text>
      </template>
      <text v-else-if="working" class="ui-copy">正在读取回复…</text>
      <AutomaticRead v-else-if="target" scope="reply" :enabled="true" @read="loadReply()" />
    </view>
    <view v-else-if="submitted" class="ui-section feedback-panel">
      <text class="ui-section-title">反馈已提交</text>
      <text class="ui-copy">运营回复会发送到通知中心。</text>
      <navigator class="ui-button" url="/pages/inbox/index">查看通知中心</navigator>
    </view>
    <view v-else class="ui-section feedback-panel">
      <text class="ui-copy">请描述你遇到的问题或建议。</text>
      <textarea
        v-model="body"
        class="feedback-input"
        aria-label="反馈内容"
        placeholder="请输入反馈内容"
        :maxlength="-1"
        :disabled="working || !!pending"
      />
      <text class="ui-meta">{{ count }} / 500</text>
      <button
        class="ui-button ui-button-primary"
        :loading="isPageActionPending('submit-feedback')"
        :disabled="working"
        @click="runPageAction(send, 'submit-feedback')"
      >
        {{ pending ? '使用原请求重试' : '提交反馈' }}
      </button>
    </view>
    <AppNotice :message="error" kind="error" />
  </AppPage>
</template>

<style scoped>
.feedback-panel {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}
.feedback-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 220rpx;
  padding: 20rpx;
  border: 1px solid var(--theme-line);
  border-radius: 18rpx;
  color: var(--theme-ink);
  background: var(--theme-surface-soft);
  font-size: 28rpx;
}
.feedback-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>

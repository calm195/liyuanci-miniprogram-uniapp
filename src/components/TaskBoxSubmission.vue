<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { config } from '@/config'
import AppSheet from '@/components/AppSheet.vue'
import CommentIdentity from '@/components/CommentIdentity.vue'
import { useLogin } from '@/composables/use-login'
import { useBoxScope } from '@/composables/use-box-scope'
import { useUserStore } from '@/stores/user'
import { useCommentIdentity } from '@/stores/comment-identity'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { session } from '@/utils/session'
import { storage } from '@/utils/storage'
import { interactionKey } from '@/api/interactions'
import { sendTask, resolveTask, boxFailure, refused } from '@/api/task-box'
import {
  cardColor,
  receiptStorageKey,
  collecting,
  validBoxBody,
  submissionLabel,
} from '@/utils/task-box'
import { displayTime } from '@/utils/time'
import type { IdentityInput } from '@/types/whispers'
import type { BoxEvent } from '@/types/task-box'

const props = defineProps<{
  event: BoxEvent
  wishId: string
  version: number
  title: string
  owner: boolean
  compose?: boolean
  remaining?: number
}>()
const emit = defineEmits<{ changed: []; consumed: []; refresh: [] }>()
const user = useUserStore()
const identityStore = useCommentIdentity()
const policy = useContentPublishingPolicyStore()
const { requestLogin } = useLogin()
const account = computed(() => (user.validated && session.getToken() ? user.user?.id : ''))
const review = ref<{
  label: string
  profile: number
  kind: string
  version: number
  eventVersion: number
}>()
const visible = ref(false)
const kind = ref('')
const body = ref('')
const identity = ref<IdentityInput>({ mode: 'anonymous' })
const choosing = ref(false)
const busy = ref(false)
const pending = ref('')
const error = ref('')
const scope = useBoxScope(restore, clear)
const eligible = computed(() => collecting(props.event) && !props.owner && props.version > 0)
const canSend = computed(
  () =>
    eligible.value && (!account.value || (props.remaining !== undefined && props.remaining > 0)),
)
const keyName = computed(() =>
  receiptStorageKey(config.apiBaseUrl, account.value || '', props.wishId),
)

function close() {
  review.value = undefined
  visible.value = false
  kind.value = ''
  body.value = ''
  choosing.value = false
  identity.value = { mode: 'anonymous' }
}
function clear() {
  close()
  error.value = ''
  pending.value = ''
  busy.value = false
}
function restore() {
  clear()
  if (account.value) {
    const key = storage.get<string>(keyName.value)
    if (typeof key === 'string' && key) pending.value = key
  }
  if (props.compose && canSend.value) {
    emit('consumed')
    if (!pending.value) begin()
  }
}
watch(
  account,
  () => {
    if (scope.visible()) restore()
  },
  { flush: 'sync' },
)
watch(canSend, (value) => {
  if (!value) close()
})
function begin() {
  if (!canSend.value || pending.value || busy.value) return
  requestLogin(async () => {
    const active = scope.active()
    const owner = account.value
    if (!owner || !canSend.value || pending.value) return
    if (user.user?.penalty_notice) {
      error.value = '请先查看账号提醒。'
      return
    }
    if (policy.requiresVerification('comment') && user.user?.verification !== 'verified') {
      uni.navigateTo({ url: '/pages/verification/index' })
      return
    }
    busy.value = true
    await identityStore.refresh()
    if (!active() || account.value !== owner) return
    busy.value = false
    if (!canSend.value || pending.value) return
    identity.value = identityStore.preference
    visible.value = true
    error.value = ''
  })
}
function configure(target?: string) {
  uni.navigateTo({
    url: target === 'profile' ? '/pages/settings/index' : '/pages/whispers/settings?rename=1',
  })
}
function notify(message: string) {
  uni.$emit('app:notice', { message, kind: 'success' })
}
async function confirm() {
  if (!canSend.value || busy.value || pending.value || !account.value || choosing.value) return
  if (!props.event.kinds.includes(kind.value)) {
    error.value = '请选择本期任务类别。'
    return
  }
  if (!validBoxBody(body.value)) {
    error.value = '请输入 1–500 字的任务内容。'
    return
  }
  const preview = identityStore.candidates?.profile_version
  error.value = identityStore.issue(identity.value)
  if (!preview || error.value) return
  const owner = account.value
  const active = scope.active()
  const current = () => active() && account.value === owner
  busy.value = true
  try {
    if (!(await identityStore.ready('wish', preview, true, 'task')))
      throw new Error('评论暂不可用。')
    if (!current() || !canSend.value || !visible.value) return
    const issue = identityStore.issue(identity.value)
    if (issue) {
      error.value = issue
      return
    }
    const nameShown = identityStore.label(identity.value)
    if (!nameShown) {
      error.value = '请重新核对公开称呼。'
      return
    }
    // 确认页保留完整称呼，不使用有按钮长度限制的原生弹窗。最后一次点击仍需重验候选。
    if (!review.value) {
      review.value = {
        label: nameShown,
        profile: preview,
        kind: kind.value,
        version: props.version,
        eventVersion: props.event.version,
      }
      return
    }
    const accepted = review.value
    review.value = undefined
    if (
      accepted.label !== nameShown ||
      accepted.kind !== kind.value ||
      accepted.profile !== preview ||
      accepted.version !== props.version ||
      accepted.eventVersion !== props.event.version
    ) {
      error.value = '活动或署名已变化，请重新核对。'
      return
    }
    // 操作标识在发送前落盘，跨页核实仅使用它和心愿 ID，禁止保存封存内容。
    const key = interactionKey()
    const name = keyName.value
    const prior = storage.get<string>(name)
    if (prior) {
      pending.value = prior
      close()
      return
    }
    try {
      storage.set(name, key)
    } catch {
      error.value = '无法保存投递凭证，任务尚未发送。'
      return
    }
    try {
      const result = await sendTask(
        props.wishId,
        props.event,
        props.version,
        kind.value,
        body.value,
        identity.value,
        preview,
        key,
      )
      if (!current()) return
      if (storage.get(name) === key) storage.remove(name)
      close()
      notify('投递' + submissionLabel(result.status) + '，可在我的任务盒核对。')
      emit('changed')
    } catch (e) {
      if (!current()) return
      if (refused(e)) {
        if (storage.get(name) === key) storage.remove(name)
        error.value = boxFailure(e)
        if ([403, 404, 409, 410].includes(Number((e as { statusCode?: number }).statusCode)))
          emit('changed')
      } else {
        close()
        pending.value = key
        error.value = '投递结果尚未确认。请核实本次操作，无需重新输入。'
      }
    }
  } catch (e) {
    if (current()) {
      review.value = undefined
      error.value = e instanceof Error ? e.message : '请重新核对署名。'
    }
  } finally {
    if (current()) busy.value = false
  }
}
async function resolve() {
  if (busy.value || !account.value || !pending.value) return
  const key = pending.value
  const name = keyName.value
  const active = scope.active()
  const current = () => active() && name === keyName.value
  busy.value = true
  try {
    const receipt = await resolveTask(props.wishId, key)
    if (!current()) return
    if (storage.get(name) === key) storage.remove(name)
    pending.value = ''
    error.value = ''
    notify(
      receipt
        ? '已核实本次投递，' + submissionLabel(receipt.status) + '。'
        : '已核实本次投递未受理。',
    )
    emit('changed')
  } catch {
    if (current()) error.value = '还未能确认结果，请稍后再核实。'
  } finally {
    if (current()) busy.value = false
  }
}
</script>
<template>
  <view v-if="pending || eligible || error">
    <button
      v-if="pending"
      class="ui-button ui-button-primary"
      :disabled="busy"
      :loading="isPageActionPending('box-resolve')"
      @click="runPageAction(resolve, 'box-resolve')"
    >
      核实本次投递
    </button>
    <button
      v-else-if="eligible && account && remaining === undefined"
      class="ui-button"
      @click="emit('refresh')"
    >
      重新核对投递名额
    </button>
    <navigator
      v-else-if="eligible && account && remaining === 0"
      class="ui-link"
      url="/pages/task-box/mine?role=sender"
      >本盒已投满 2 张 · 管理我的投递 ›</navigator
    >
    <button v-else-if="canSend" class="attach" :disabled="busy" @click="begin">挂一张任务卡</button
    ><view v-if="canSend && account" class="quota">每人最多 2 张 · 还可投 {{ remaining }} 张</view>
    <AppNotice v-if="!visible" :message="error" :kind="pending ? 'uncertain' : 'error'" />
    <AppSheet
      v-if="visible"
      :title="review ? '确认挂卡' : '挂一张任务卡'"
      :busy="busy"
      @close="close"
    >
      <view v-if="review" class="ui-stack">
        <text class="ui-section-title">{{ title }}</text>
        <view class="confirm-card" :style="{ borderLeftColor: cardColor(review.kind) }">
          <text class="ui-copy">任务类别 · {{ review.kind }}</text>
          <text class="ui-copy">公开署名 · {{ review.label }}</text>
        </view>
        <text class="ui-copy"
          >过审后，所有能看这条心愿的人都能看到类别和称呼，不显示头像，可能据此推测参与及过审情况。{{
            identity.mode === 'anonymous' ? '固定署名可跨帖辨认。' : ''
          }}</text
        >
        <text class="ui-copy"
          >开盒前仅你能在本人记录回看、修改或撤回，停收后不可修改。改稿须重审。审核人员可核查正文，过审正文最早于
          {{ displayTime(event.opens_at) }} 公开。</text
        >
        <AppNotice :message="error" kind="error" />
        <button
          class="ui-button ui-button-primary"
          :disabled="busy"
          :loading="isPageActionPending('box-seal')"
          @click="runPageAction(confirm, 'box-seal')"
        >
          确认并封存
        </button>
        <button class="ui-button" :disabled="busy" @click="review = undefined">继续编辑</button>
      </view>
      <view v-else class="ui-stack">
        <view class="task-cover"
          ><view class="stamp">✦ {{ event.category.trim() }} · 投递任务卡</view
          ><view class="title">{{ title }}</view
          ><view class="stamp">{{ displayTime(event.opens_at) }} 统一开启</view></view
        >
        <text class="ui-section-title">选一类任务卡</text>
        <text class="ui-copy">每人每盒最多 2 张 · 还可投 {{ remaining }} 张</text>
        <view class="task-kinds">
          <button
            v-for="item in event.kinds"
            :key="item"
            :style="{ borderLeft: '8rpx solid ' + cardColor(item) }"
            :aria-pressed="kind === item"
            class="ui-button"
            :class="{ 'ui-button-primary': kind === item }"
            :disabled="busy"
            @click="kind = item"
          >
            {{ item }}
          </button>
        </view>
        <textarea
          v-model="body"
          class="ui-textarea"
          :maxlength="-1"
          :disabled="busy"
          placeholder="写一件希望对方试试的小事，最多 500 字"
        />
        <CommentIdentity
          :identity="identity"
          caption="公开署名"
          task
          :disabled="busy"
          @change="identity = $event"
          @choosing="choosing = $event"
          @configure="configure"
        />
        <AppNotice :message="error" kind="error" />
        <button
          class="ui-button ui-button-primary"
          :disabled="busy || choosing"
          :loading="isPageActionPending('box-submit')"
          @click="runPageAction(confirm, 'box-submit')"
        >
          核对挂卡信息
        </button>
      </view>
    </AppSheet>
  </view>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.attach {
  @include p.main(24rpx);
}
.quota {
  font-size: 23rpx;
  color: #a17b5f;
  text-align: center;
  margin-top: 10rpx;
}
.task-cover {
  @include p.cream;
  padding: 30rpx;
  border-radius: 28rpx;
  overflow-wrap: anywhere;
}
.task-cover .title {
  font-size: 33rpx;
  font-weight: 700;
  line-height: 1.4;
  margin: 16rpx 0 8rpx;
  color: #843524;
}
.task-cover .stamp {
  font-size: 23rpx;
  color: #a17b5f;
}

.task-kinds {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}
.task-kinds button {
  width: auto;
  max-width: 100%;
  margin: 0;
  padding-inline: 28rpx;
  overflow-wrap: anywhere;
}
.confirm-card {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  padding: 24rpx;
  overflow-wrap: anywhere;
  border-radius: 20rpx;
  border-left: 8rpx solid;
  background: var(--theme-mint);
}
</style>

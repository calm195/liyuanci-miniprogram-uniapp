<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import { computed, ref, watch } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { useDeletionStore } from '@/stores/deletion'
import { session } from '@/utils/session'
import { canDeleteAccount } from '@/utils/deletion'

const user = useUserStore()
const deletion = useDeletionStore()
const acknowledged = ref(false)
watch(
  [() => user.user?.id, () => session.getEpoch()],
  () => {
    acknowledged.value = false
    checked.value = false
    confirming.value = false
  },
  { flush: 'sync' },
)
const preparing = ref(false)
const confirming = ref(false)
const notice = ref('')
const checked = ref(false)
const eligible = computed(() => checked.value && canDeleteAccount(user.user, user.validated))
let visible = false
let generation = 0
const busy = computed(
  () => preparing.value || confirming.value || deletion.submitting || deletion.reading,
)
const maySubmit = computed(
  () =>
    !config.useMock &&
    acknowledged.value &&
    !busy.value &&
    !deletion.receipt &&
    !deletion.uncertain &&
    eligible.value,
)
async function refresh() {
  if (busy.value || config.useMock || deletion.receipt || deletion.uncertain || !session.getToken())
    return
  const current = ++generation
  checked.value = false
  preparing.value = true
  notice.value = ''
  try {
    await user.refresh(false, true)
    if (visible && current === generation) checked.value = user.validated
  } catch {
    if (visible && current === generation) notice.value = '当前账号资格读取失败，请重试。'
  } finally {
    if (current === generation) preparing.value = false
  }
}
async function confirmDeletion() {
  if (!maySubmit.value) return
  const owner = user.user!.id
  const epoch = session.getEpoch()
  const version = user.user!.version
  await refresh()
  if (!visible || owner !== user.user?.id || epoch !== session.getEpoch() || !maySubmit.value)
    return
  if (version !== user.user!.version) {
    acknowledged.value = false
    notice.value = '账号信息已更新，请重新核对并勾选。'
    return
  }
  const current = generation
  confirming.value = true
  uni.showModal({
    title: '确认注销本人账号？',
    content:
      '受理后当前会话将失效，普通内容和相关交互不可继续访问，清理将在后台进行。此操作不可撤销，是否确认提交？',
    confirmText: '确认注销',
    success: (result) => {
      if (current !== generation) return
      confirming.value = false
      if (!result.confirm || version !== user.user?.version) {
        acknowledged.value = false
        if (result.confirm) notice.value = '账号信息已更新，请重新核对并勾选。'
        return
      }
      if (
        !visible ||
        !acknowledged.value ||
        owner !== user.user?.id ||
        epoch !== session.getEpoch()
      )
        return
      acknowledged.value = false
      void submitDeletion(owner, epoch, version)
    },
    fail: () => {
      if (current !== generation) return
      acknowledged.value = false
      confirming.value = false
    },
  })
}
async function submitDeletion(owner: string, epoch: number, version: number, retry = false) {
  await deletion.submit(owner, epoch, version, retry)
  // 首次响应丢失时，只允许原有效会话核实同一请求，禁止构造新命令。
  if (
    !retry &&
    deletion.uncertain &&
    owner === user.user?.id &&
    epoch === session.getEpoch() &&
    session.getToken()
  ) {
    await deletion.submit(owner, epoch, version, true)
  }
  if (deletion.receipt && !session.getToken()) {
    const warning = deletion.error
    const message = '注销已受理，已退出登录。其余清理由系统自动完成。'
    notice.value = message
    uni.reLaunch({
      url: '/pages/profile/index',
      success: () => {
        if (session.getToken()) return
        uni.$emit('app:notice', {
          message,
          description: warning || undefined,
          kind: warning ? 'warning' : 'success',
        })
      },
    })
    return
  }
  if (visible && !deletion.uncertain && deletion.error && session.getToken()) {
    await refresh()
  }
}
function retry() {
  if (busy.value || !visible || !deletion.uncertain) return
  return submitDeletion('', -1, -1, true)
}
function toggle(event: { detail: { value: string[] } }) {
  acknowledged.value = event.detail.value.includes('ack')
}
function leave() {
  visible = false
  generation++
  preparing.value = false
  confirming.value = false
  checked.value = false
  acknowledged.value = false
  notice.value = ''
}
onShow(() => {
  visible = true
  void refresh()
})
onHide(leave)
onUnload(leave)
onPullDownRefresh(async () => {
  try {
    await refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
useLoginRefresh(() => refresh())
</script>
<template>
  <AppPage responsive-padding>
    <PageHeading title="账号注销" description="请先了解注销会带来的影响。" />
    <view class="ui-section ui-stack">
      <text class="ui-copy"
        >注销受理后，账号会话将撤销，普通资料、心愿、故事、申请和双方普通聊天等进入清理，相关内容不可继续访问，旧审核或投递不会恢复这些内容。</text
      >
      <text class="ui-copy"
        >尚存用户自有内容按隐私规则处理，必要时保持屏障并重新审核；注销不会使其自动公开或恢复原匹配。</text
      >
      <text class="ui-copy"
        >已认定违规或已生成危机事件的限定证据按规则保留。备份保留 90
        天，恢复须重新执行删除；注销不表示立即抹除全部备份或合法保留证据。</text
      >
      <text class="ui-copy">注销不可撤销。受理后立即退出所有设备，系统会自动继续清理。</text>
    </view>
    <text v-if="config.useMock" class="ui-copy">合成模式不提交注销。</text>
    <template v-if="!deletion.receipt && !deletion.uncertain">
      <LoginLink v-if="!user.isLoggedIn" class="ui-link">前往登录</LoginLink>
      <button
        v-if="user.isLoggedIn && (!checked || !user.validated)"
        class="ui-button"
        :disabled="busy || config.useMock"
        :loading="isPageActionPending('pages-deletion-index-button-1')"
        @click="runPageAction(() => refresh(), 'pages-deletion-index-button-1')"
      >
        重新读取账号资格
      </button>
      <template v-if="user.isLoggedIn && !config.useMock">
        <text v-if="preparing" class="ui-copy">正在校验注销资格…</text>
        <text v-else-if="!notice && (!checked || !user.validated)" class="ui-copy"
          >注销资格尚未校验，请重新读取。</text
        >
        <text v-else-if="checked && !eligible" class="ui-copy">当前服务未开放账号注销。</text>
      </template>
      <checkbox-group
        v-if="user.isLoggedIn && eligible"
        @change="runPageAction(() => toggle($event))"
      >
        <label
          ><checkbox
            value="ack"
            :checked="acknowledged"
            :disabled="busy"
          />我已阅读注销影响，确认申请注销本人账号</label
        >
      </checkbox-group>
      <button
        v-if="user.isLoggedIn"
        class="ui-button ui-button-primary"
        :disabled="!maySubmit"
        :loading="isPageActionPending('pages-deletion-index-button-2')"
        @click="runPageAction(() => confirmDeletion(), 'pages-deletion-index-button-2')"
      >
        申请注销账号
      </button>
    </template>
    <text v-if="deletion.submitting" class="ui-copy">正在提交，请等待受理结果…</text>
    <view v-if="deletion.uncertain" class="ui-section ui-stack">
      <text class="ui-copy">注销结果尚未确认，请勿重复发起。系统会继续处理已受理的任务。</text>
      <button
        class="ui-button"
        :disabled="busy || !user.isLoggedIn"
        :loading="isPageActionPending('pages-deletion-index-button-3')"
        @click="runPageAction(() => retry(), 'pages-deletion-index-button-3')"
      >
        核实本次结果
      </button>
    </view>
    <AppNotice :message="notice" :kind="deletion.receipt ? 'success' : 'info'" />
    <AppNotice :message="deletion.error" :kind="deletion.uncertain ? 'uncertain' : 'error'" />
  </AppPage>
</template>

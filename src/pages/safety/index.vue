<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import { useActionRecoveryStore } from '@/stores/action-recovery'
import { displayTime } from '@/utils/time'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { listWarnings, listAppeals, writeWarning, submitAppeal } from '@/api/safety'
import { ownPenaltyNotification } from '@/api/safety-targets'
import {
  checkSafetyPage,
  findSafetyItem,
  validWarning,
  warningConfirmable,
  acceptedSafety,
} from '@/utils/safety'
import type { Warning, Appeal, AppealInput } from '@/types/safety'

const user = useUserStore()
const recovery = useActionRecoveryStore()
const targetAppeal = ref('')
const targetWarning = ref('')
const penaltySummary = ref('')
let fromNotice = false
const appealLabels: Record<string, string> = {
  pending: '待复核',
  accepted: '已撤销处罚',
  rejected: '维持处罚',
}
const tab = ref<'warnings' | 'appeals'>('warnings')
const warnings = ref<Warning[]>([])
const appeals = ref<Appeal[]>([])
const selected = ref<Warning | null>(null)
const cursor = ref<string | null>(null)
const countdown = ref(0)
const penaltyId = ref('')
const targetPenalty = ref('')
const notificationId = ref('')
const warningSource = ref(false)
const body = ref('')
const readOwner = ref('')
const readEpoch = ref(-1)
const busy = ref(false)
const writing = ref(false)
const uncertain = ref(false)
const error = ref('')
const notice = ref('')
let visible = false
let generation = 0
let timer: ReturnType<typeof globalThis.setInterval> | undefined
let pending: { input: AppealInput; key: string } | null = null
const seen = new Set<string>()
const isScoped = () =>
  user.validated && readOwner.value === user.user?.id && readEpoch.value === session.getEpoch()
const scoped = computed(isScoped)
const warningRows = computed(() => (scoped.value ? warnings.value : []))
const appealRows = computed(() => (scoped.value ? appeals.value : []))
const activeWarning = computed(() => (scoped.value ? selected.value : null))
const permitted = (action: string) =>
  visible &&
  !config.useMock &&
  isScoped() &&
  !!session.getToken() &&
  !!user.user?.allowed_actions.includes(action)
const mayAck = computed(
  () =>
    !!activeWarning.value &&
    warningConfirmable(activeWarning.value) &&
    permitted('postMeWarningsIdAck'),
)
function stopTimer() {
  if (timer !== undefined) globalThis.clearInterval(timer)
  timer = undefined
}
function clear() {
  stopTimer()
  warnings.value = []
  appeals.value = []
  selected.value = null
  cursor.value = null
  countdown.value = 0
  penaltyId.value = ''
  penaltySummary.value = ''
  body.value = ''
  readOwner.value = ''
  readEpoch.value = -1
  pending = null
  uncertain.value = false
  seen.clear()
}
function key() {
  return `safety-${Date.now()}-${Math.random().toString(36).slice(2)}`
}
function selectWarning(warning: Warning, remaining = warning.remaining_seconds) {
  stopTimer()
  selected.value = warning
  countdown.value = remaining
  if (!warning.first_displayed_at || warning.remaining_seconds === 0 || warning.acknowledged_at)
    return
  const current = generation
  // 本地倒数不解锁确认；倒数结束后再次读取服务端时间与版本。
  timer = globalThis.setInterval(() => {
    if (!visible || current !== generation || !isScoped()) {
      stopTimer()
      return
    }
    countdown.value = Math.max(0, countdown.value - 1)
    if (countdown.value === 0) {
      stopTimer()
      void refreshWarning()
    }
  }, 1000)
}
function finish(current: number, write = false) {
  if (!visible || current !== generation) return
  if (write) writing.value = false
  else busy.value = false
  if (!isScoped()) clear()
}
async function load(more = false) {
  if (writing.value || uncertain.value || (more && (busy.value || !scoped.value || !cursor.value)))
    return
  const current = ++generation
  let owner = user.user?.id
  const epoch = session.getEpoch()
  const next = more ? cursor.value! : undefined
  const active = () =>
    visible &&
    current === generation &&
    (!owner || owner === user.user?.id) &&
    epoch === session.getEpoch()
  if (!more) clear()
  error.value = ''
  notice.value = ''
  busy.value = false
  if (config.useMock || !session.getToken()) {
    error.value = '请登录并连接真实服务后查看警告与申诉。'
    return
  }
  busy.value = true
  try {
    await user.refresh(false)
    if (!active()) return
    owner = user.user?.id
    if (!owner) throw new Error('无法核验本人会话')
    readOwner.value = owner
    readEpoch.value = epoch
    if (!permitted(tab.value === 'warnings' ? 'getMeWarnings' : 'getMeAppeals')) {
      clear()
      error.value = '当前账号暂无查看权限。'
      return
    }
    if (!more && fromNotice && targetPenalty.value && permitted('getMeWarnings')) {
      const owned = await ownPenaltyNotification(notificationId.value, targetPenalty.value, active)
      if (!active()) return
      if (!owned) {
        targetPenalty.value = ''
        notice.value = '当前处罚引用无法核验，请从本人警告或处罚通知重新进入。'
      } else {
        const warning = await findSafetyItem(
          listWarnings,
          (w) => w.id === targetPenalty.value && validWarning(w),
          active,
        )
        if (!active()) return
        if (warning) {
          tab.value = 'warnings'
          targetWarning.value = warning.id
          targetPenalty.value = ''
        }
      }
      fromNotice = false
    }
    if (tab.value === 'warnings') {
      const page = await listWarnings(next)
      if (!active()) return
      checkSafetyPage(page)
      if (page.items.some((item) => !validWarning(item))) throw new Error('警告投影异常')
      if (!more && targetWarning.value) {
        const focused =
          page.items.find((w) => w.id === targetWarning.value) ??
          (await findSafetyItem(
            listWarnings,
            (w) => w.id === targetWarning.value && validWarning(w),
            active,
          ))
        if (!active()) return
        if (!focused) notice.value = '当前警告已失效或不属于本人。'
        else {
          page.items = [focused, ...page.items.filter((w) => w.id !== focused.id)]
          if (focused.first_displayed_at) selected.value = focused
        }
      }
      warnings.value = [
        ...new Map(
          [...(more ? warnings.value : []), ...page.items].map((item) => [item.id, item]),
        ).values(),
      ]
      // 通知定位会把后续页的警告置顶。翻页合并后重新绑定相同 ID 的最新记录及本轮计时器。
      const previous = selected.value
      if (previous) {
        const latest = warnings.value.find((item) => item.id === previous.id)
        if (latest && !latest.acknowledged_at && latest.first_displayed_at) {
          selectWarning(
            latest,
            more && latest === previous ? countdown.value : latest.remaining_seconds,
          )
        } else {
          stopTimer()
          selected.value = null
        }
      }
      cursor.value = page.next_cursor
    } else {
      const page = await listAppeals(next)
      if (!active()) return
      checkSafetyPage(page)
      if (
        page.items.some(
          (item) =>
            !item.id ||
            !Number.isSafeInteger(item.version) ||
            item.version < 1 ||
            typeof item.status !== 'string',
        )
      )
        throw new Error('申诉投影异常')
      if (!more && targetAppeal.value) {
        const focused =
          page.items.find((w) => w.id === targetAppeal.value) ??
          (await findSafetyItem(listAppeals, (w) => w.id === targetAppeal.value, active))
        if (!active()) return
        if (!focused) notice.value = '当前申诉已失效或不属于本人。'
        else page.items = [focused, ...page.items.filter((w) => w.id !== focused.id)]
      }
      appeals.value = [
        ...new Map(
          [...(more ? appeals.value : []), ...page.items].map((item) => [item.id, item]),
        ).values(),
      ]
      cursor.value = page.next_cursor
      if (!more && targetPenalty.value && permitted('postMeAppeals')) {
        const owned = warningSource.value
          ? permitted('getMeWarnings') &&
            (await findSafetyItem(
              listWarnings,
              (w) => w.id === targetPenalty.value && validWarning(w),
              active,
            ))
          : await ownPenaltyNotification(notificationId.value, targetPenalty.value, active)
        if (!active()) return
        if (owned) {
          penaltyId.value = targetPenalty.value
          if (typeof owned === 'object') penaltySummary.value = owned.notice
          const saved = recovery.get('penalty:' + penaltyId.value)
          if (saved?.kind === 'appeal') {
            pending = { input: { penalty_id: saved.penalty, body: saved.body }, key: saved.key }
            body.value = saved.body
            uncertain.value = true
          }
        } else notice.value = '当前处罚引用无法核验，请从本人警告或处罚通知重新进入。'
      }
    }
    if (cursor.value) {
      if (seen.has(cursor.value)) throw new Error('列表游标重复')
      seen.add(cursor.value)
    }
  } catch (e) {
    if (active()) {
      clear()
      error.value =
        e instanceof RequestError && [401, 403].includes(e.statusCode)
          ? '当前账号暂无查看权限。'
          : '读取失败，请刷新后重试。'
    }
  } finally {
    finish(current)
  }
}
async function refreshWarning() {
  if (busy.value || writing.value || !selected.value || !permitted('getMeWarnings')) return
  const warning = selected.value
  const current = generation
  const active = () => visible && current === generation && isScoped()
  busy.value = true
  error.value = ''
  try {
    const latest = await findSafetyItem(listWarnings, (item) => item.id === warning.id, active)
    if (!active()) return
    if (!latest) {
      selected.value = null
      warnings.value = warnings.value.filter((item) => item.id !== warning.id)
      stopTimer()
      notice.value = '警告状态已更新，请刷新列表。'
      return
    }
    if (!validWarning(latest)) throw new Error('警告时间异常')
    warnings.value = warnings.value.map((item) => (item.id === latest.id ? latest : item))
    selectWarning(latest)
  } catch {
    if (active()) {
      selected.value = null
      stopTimer()
      error.value = '确认时间核验失败，请刷新警告后重试。'
    }
  } finally {
    finish(current)
  }
}
async function warningAction(warning: Warning, action: 'display' | 'ack') {
  const permission = action === 'display' ? 'postMeWarningsIdDisplay' : 'postMeWarningsIdAck'
  if (
    busy.value ||
    writing.value ||
    !permitted(permission) ||
    !warnings.value.includes(warning) ||
    !validWarning(warning) ||
    (action === 'ack' && (selected.value !== warning || !mayAck.value))
  )
    return
  const current = generation
  const active = () => visible && current === generation && isScoped()
  writing.value = true
  error.value = ''
  notice.value = ''
  stopTimer()
  try {
    const result = await writeWarning(warning, action, key())
    if (!active()) return
    if (
      result.id !== warning.id ||
      !validWarning(result) ||
      (action === 'ack' && !result.acknowledged_at) ||
      (action === 'display' && !result.first_displayed_at)
    )
      throw new Error('警告回执异常')
    if (action === 'ack') {
      warnings.value = warnings.value.filter((item) => item.id !== warning.id)
      selected.value = null
      targetWarning.value = ''
      notice.value = '警告已确认，确认不代表解除其他处罚。'
    } else {
      warnings.value = warnings.value.map((item) => (item.id === warning.id ? result : item))
      targetWarning.value = warning.id
      selectWarning(result)
    }
  } catch {
    if (!active()) return
    writing.value = false
    await load()
    if (visible && scoped.value)
      notice.value = '警告状态或确认时间已变化，已重新读取，请手动核对；未自动重试。'
  } finally {
    finish(current, true)
  }
}
async function appeal() {
  if (busy.value || writing.value || !penaltyId.value || !permitted('postMeAppeals')) return
  if (!pending && !body.value.trim()) {
    error.value = '请填写申诉说明。'
    return
  }
  const current = generation
  const active = () => visible && current === generation && isScoped()
  writing.value = true
  error.value = ''
  notice.value = ''
  try {
    if (!pending) {
      const input = { penalty_id: penaltyId.value, body: body.value }
      const confirmed = await new Promise<boolean>((resolve) =>
        uni.showModal({
          title: '确认申诉',
          content: '提交后等待平台复核，受理不代表撤销处罚。是否提交？',
          success: (result) => resolve(result.confirm),
          fail: () => resolve(false),
        }),
      )
      if (!confirmed || !active() || !permitted('postMeAppeals')) return
      const commandKey = key()
      if (
        !recovery.save('penalty:' + input.penalty_id, {
          kind: 'appeal',
          owner: readOwner.value,
          epoch: readEpoch.value,
          key: commandKey,
          penalty: input.penalty_id,
          body: input.body,
        })
      ) {
        error.value = '请重新读取当前处罚，核对上次申诉状态。'
        return
      }
      pending = { input, key: commandKey }
    }
    if (!active() || !permitted('postMeAppeals')) return
    const result = await submitAppeal(pending.input, pending.key)
    if (!active()) return
    if (!acceptedSafety(result)) throw new Error('申诉回执异常')
    recovery.remove('penalty:' + pending.input.penalty_id, pending.key)
    targetAppeal.value = result.id
    pending = null
    uncertain.value = false
    body.value = ''
    targetPenalty.value = ''
    penaltyId.value = ''
    writing.value = false
    await load()
    if (visible && scoped.value) notice.value = '申诉已受理，等待复核；当前处罚仍以服务端状态为准。'
  } catch (failure) {
    if (!active()) return
    if (
      failure instanceof RequestError &&
      failure.businessError &&
      failure.statusCode >= 400 &&
      failure.statusCode < 500 &&
      ![408, 429].includes(failure.statusCode)
    ) {
      if (pending) recovery.remove('penalty:' + pending.input.penalty_id, pending.key)
      pending = null
      uncertain.value = false
      writing.value = false
      await load()
      if (visible && scoped.value) notice.value = '处罚或权限状态已变化，请核对后手动操作。'
    } else {
      uncertain.value = true
      error.value = '结果尚未确认，重试将复用原申诉内容和幂等键。'
    }
  } finally {
    finish(current, true)
  }
}
function selectTab(value: 'warnings' | 'appeals') {
  if (busy.value || writing.value || uncertain.value) return
  tab.value = value
  targetWarning.value = targetAppeal.value = ''
  return load()
}
function openAppeal(warning: Warning) {
  if (
    busy.value ||
    writing.value ||
    !scoped.value ||
    !warnings.value.includes(warning) ||
    !permitted('postMeAppeals')
  )
    return
  targetPenalty.value = warning.id
  warningSource.value = true
  notificationId.value = ''
  selectTab('appeals')
}
function leave() {
  visible = false
  generation++
  clear()
  busy.value = false
  writing.value = false
  error.value = ''
  notice.value = ''
}
watch(
  [() => user.user?.id, () => session.getEpoch()],
  ([next, nextEpoch], [previous, previousEpoch]) => {
    if (nextEpoch === previousEpoch && !previous && next) return
    targetWarning.value = targetAppeal.value = ''
    fromNotice = false
    generation++
    clear()
    targetPenalty.value = ''
    warningSource.value = false
    notificationId.value = ''
    busy.value = false
    writing.value = false
  },
  { flush: 'sync' },
)
onLoad((query) => {
  targetWarning.value = typeof query?.warningId === 'string' ? query.warningId : ''
  targetAppeal.value = typeof query?.appealId === 'string' ? query.appealId : ''
  if (query?.tab === 'appeals' || query?.penaltyId || targetAppeal.value) tab.value = 'appeals'
  fromNotice = query?.from === 'notice' || (!query?.tab && !!query?.penaltyId)
  targetPenalty.value = typeof query?.penaltyId === 'string' ? query.penaltyId : ''
  notificationId.value = typeof query?.notificationId === 'string' ? query.notificationId : ''
})
onShow(() => {
  visible = true
  void load()
})
onHide(leave)
onUnload(leave)
onPullDownRefresh(async () => {
  try {
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
useLoginRefresh(() => load())
</script>
<template>
  <AppPage responsive-padding>
    <LoginLink v-if="!user.isLoggedIn" class="ui-link">前往登录</LoginLink>
    <text v-if="scoped && user.user?.penalty_notice" class="ui-copy">{{
      user.user.penalty_notice
    }}</text>
    <view class="safety-tabs">
      <button
        class="ui-button"
        :class="{ 'ui-button-primary': tab === 'warnings' }"
        :aria-pressed="tab === 'warnings'"
        :disabled="busy || writing || uncertain"
        :loading="isPageActionPending('pages-safety-index-button-1')"
        @click="runPageAction(() => selectTab('warnings'), 'pages-safety-index-button-1')"
      >
        本人警告
      </button>
      <button
        class="ui-button"
        :class="{ 'ui-button-primary': tab === 'appeals' }"
        :aria-pressed="tab === 'appeals'"
        :disabled="busy || writing || uncertain"
        :loading="isPageActionPending('pages-safety-index-button-2')"
        @click="runPageAction(() => selectTab('appeals'), 'pages-safety-index-button-2')"
      >
        本人申诉
      </button></view
    >

    <template v-if="tab === 'warnings'">
      <text v-if="scoped && !busy && !warningRows.length" class="ui-copy">暂无未确认警告</text>
      <view v-for="warning in warningRows" :key="warning.id" class="ui-section ui-stack">
        <text v-if="targetWarning === warning.id" class="safety-caption">通知对应的警告</text>
        <text class="ui-copy">{{ warning.notice }}</text>
        <text class="safety-caption">{{
          warning.first_displayed_at
            ? '已阅读 · ' + displayTime(warning.first_displayed_at)
            : '尚未阅读 · 打开后需阅读 30 秒'
        }}</text>
        <button
          class="ui-button"
          :disabled="busy || writing || !permitted('postMeWarningsIdDisplay')"
          :loading="isPageActionPending('pages-safety-index-button-4' + ':' + warning.id)"
          @click="
            runPageAction(
              () => warningAction(warning, 'display'),
              'pages-safety-index-button-4' + ':' + warning.id,
            )
          "
        >
          {{ warning.first_displayed_at ? '核对剩余时间' : '阅读警告' }}
        </button>
        <template v-if="activeWarning?.id === warning.id">
          <text v-if="warning.confirmable_at" class="ui-copy"
            >可确认时间 · {{ displayTime(warning.confirmable_at) }}</text
          >
          <text class="ui-copy"
            >{{
              countdown
                ? '还需阅读 ' + countdown + ' 秒'
                : mayAck
                  ? '现在可以确认阅读'
                  : '正在核对时间'
            }}，确认阅读不会自动解除处罚。</text
          >
          <button
            class="ui-button"
            :disabled="busy || writing"
            :loading="isPageActionPending('pages-safety-index-button-5' + ':' + warning.id)"
            @click="
              runPageAction(
                () => refreshWarning(),
                'pages-safety-index-button-5' + ':' + warning.id,
              )
            "
          >
            核对服务端确认时间
          </button>
          <button
            class="ui-button"
            :disabled="busy || writing || !mayAck"
            :loading="isPageActionPending('pages-safety-index-button-6' + ':' + warning.id)"
            @click="
              runPageAction(
                () => warningAction(warning, 'ack'),
                'pages-safety-index-button-6' + ':' + warning.id,
              )
            "
          >
            已阅读并确认
          </button>
        </template>
        <button
          class="ui-button"
          :disabled="busy || writing || !permitted('postMeAppeals')"
          :loading="isPageActionPending('pages-safety-index-button-7' + ':' + warning.id)"
          @click="
            runPageAction(
              () => openAppeal(warning),
              'pages-safety-index-button-7' + ':' + warning.id,
            )
          "
        >
          对此警告申诉
        </button>
      </view>
    </template>
    <template v-else>
      <view v-if="scoped && penaltyId" class="ui-section ui-stack">
        <text class="ui-copy"
          >申诉对象 · {{ penaltySummary || '本人处罚记录 ' + penaltyId.slice(-6) }}</text
        >
        <text class="safety-caption">受理不会自动解除处罚。</text>
        <textarea
          v-model="body"
          class="ui-textarea"
          placeholder-class="field-placeholder"
          :maxlength="-1"
          :disabled="writing || uncertain"
          placeholder="请填写申诉说明"
        />
        <button
          class="ui-button"
          :disabled="busy || writing || !permitted('postMeAppeals')"
          :loading="isPageActionPending('pages-safety-index-button-8')"
          @click="runPageAction(() => appeal(), 'pages-safety-index-button-8')"
        >
          {{ uncertain ? '重试同一次申诉' : '提交申诉' }}
        </button>
      </view>
      <text v-if="scoped && !penaltyId" class="ui-copy"
        >可在「本人警告」选择对应记录提交申诉。</text
      >
      <text v-if="uncertain" class="ui-copy">结果尚未确认，本次登录期间将保留原申诉供核实。</text>
      <view v-for="(item, index) in appealRows" :key="item.id" class="ui-section ui-stack">
        <text class="ui-copy"
          >{{ item.id === targetAppeal ? '通知对应的申诉' : '申诉 ' + (index + 1) }} ·
          {{ appealLabels[item.status] || '状态待核对' }}</text
        >
        <text v-if="item.reason" class="ui-copy">处理说明：{{ item.reason }}</text>
      </view>
      <text v-if="scoped && !busy && !appealRows.length" class="ui-copy">暂无申诉记录</text>
    </template>
    <button
      v-if="scoped && cursor"
      class="ui-button"
      :disabled="busy || writing || uncertain"
      :loading="isPageActionPending('pages-safety-index-button-9')"
      @click="runPageAction(() => load(true), 'pages-safety-index-button-9')"
    >
      加载下一页
    </button>
    <button
      v-if="error && !uncertain && user.isLoggedIn"
      class="ui-link"
      :disabled="busy || writing"
      @click="load()"
    >
      重新读取
    </button>
    <AppNotice :message="notice" kind="info" />
    <AppNotice :message="error" kind="error" />
  </AppPage>
</template>
<style scoped>
.safety-tabs {
  display: flex;
  gap: 16rpx;
  margin: 20rpx 0;
}
.safety-tabs button {
  flex: 1;
}
.safety-caption {
  font-size: 26rpx;
  color: var(--theme-muted);
}
</style>

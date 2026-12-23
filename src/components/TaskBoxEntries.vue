<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, ref } from 'vue'
import { myBoxHome, boxEvents } from '@/api/task-box'
import type { BoxEvent, BoxHome } from '@/types/task-box'
import { boxCountdown, cardColor } from '@/utils/task-box'
import { useBoxScope } from '@/composables/use-box-scope'
import { boxDate } from '@/utils/box-presentation'
import TaskBoxCover from './TaskBoxCover.vue'
import { openBoxWishEditor, openMainPage } from '@/utils/navigation'
import { useLogin } from '@/composables/use-login'
import { session } from '@/utils/session'
import { useUserStore } from '@/stores/user'
const user = useUserStore()
const { requestLogin } = useLogin()
const home = ref<BoxHome>()
const box = computed(() => home.value?.box)
// 首页只展示当前活动的一张卡。封存期只消费已获授权的汇总，不读取投递人或任务正文。
const cover = computed(() => {
  const first = entries.value[0]
  if (!first) return
  const { event, countdown } = first
  const record = box.value
  const state = record?.current_state
  const published = state === 'published'
  const opened = event.phase === 'open'
  const date = boxDate(event.opens_at).dotted
  const total = record?.task_count
  const done = record?.completed_count
  const summary = {
    event,
    sealed: published && !opened,
    title: published || opened ? event.name : record?.title || '发起' + event.name,
    badge: opened
      ? '已开盒'
      : boxDate(event.starts_at).short + ' - ' + boxDate(event.opens_at).short,
    copy: event.description.trim() || '邀请朋友为你挂卡，等到 ' + date + ' 一起拆开。',
    footer: '每人每期一个盒子',
    action: home.value && !home.value.can_create ? '暂不能发起' : '去发起',
    slots: !record && !opened,
    colors: [] as string[],
    extra: 0,
  }
  if (!record) {
    if (opened)
      return {
        ...summary,
        copy: event.description.trim() || '本期已开盒，看看同学们收到了什么任务。',
        action: '去心愿广场',
        footer: '',
      }
    return { ...summary, footer: '发帖后别人才会来挂卡　·　开盒前正文保密' }
  }
  if (!published) {
    const draft = state === 'draft'
    const rejected = state === 'rejected'
    const ready = state === 'ready'
    const unavailable = state === 'unavailable'
    return {
      ...summary,
      badge: unavailable
        ? '暂不可用'
        : draft
          ? '草稿'
          : rejected
            ? '待修改'
            : ready
              ? '待发布'
              : '审核中',
      copy: unavailable
        ? '已有任务盒，暂时无法查看。'
        : draft
          ? '已保存草稿，可以接着写。'
          : rejected
            ? '请查看修改建议，修改后重新提交。'
            : ready
              ? '已通过审核，请查看发布状态。'
              : '审核通过后可在这里查看任务盒进度。',
      action: unavailable ? '暂不可查看' : draft ? '继续写' : rejected ? '查看建议' : '查看进度',
      footer: '仅自己可见',
    }
  }
  summary.badge = opened ? '已开盒' : '封存中'
  summary.action = opened
    ? '去拆盒'
    : countdown?.days
      ? '距开启 ' + countdown.days + ' 天'
      : '正在核实'
  summary.footer = opened ? '我发起的任务盒' : '内容对你也是保密的　·　我发起的任务盒'
  if (total === undefined) {
    summary.copy = '任务进度待核实'
    return summary
  }
  summary.slots = total === 0 && !opened
  summary.copy = opened
    ? !total
      ? '已开盒 · 暂无任务卡'
      : done === undefined
        ? '完成进度待核实'
        : '已完成 ' + done + ' / ' + total + ' 张任务卡'
    : total
      ? '已经挂上 ' + total + ' 张卡，写了什么要等到 ' + date + ' 才能看到'
      : '还没有任务卡，快邀请朋友挂上第一张吧。'
  summary.colors = (record.card_kinds ?? []).slice(0, 5).map(cardColor)
  summary.extra = total - summary.colors.length
  return summary
})
async function enter(event: BoxEvent) {
  if (reading.value || failed.value || box.value?.current_state === 'unavailable') return
  if (event.phase === 'open' && !box.value && !session.getToken()) {
    try {
      await openMainPage('/pages/wishes/index')
    } catch {
      uni.$emit('app:notice', { kind: 'error', message: '暂时无法打开心愿广场。' })
    }
    return
  }
  requestLogin(async () => {
    await refresh()
    const progress = home.value
    if (
      !scope.visible() ||
      failed.value ||
      !progress ||
      progress.event?.id !== event.id ||
      !user.validated ||
      !user.user?.id
    )
      return
    const record = progress.box
    try {
      if (record?.wish_id) {
        const id = encodeURIComponent(record.wish_id)
        if (
          record.current_state === 'draft' &&
          record.allowed_actions?.includes('putWishesIdContent')
        )
          await openMainPage('/pages/wishes/index?own=1&edit=' + id)
        else await uni.navigateTo({ url: '/pages/wish-detail/index?id=' + id + '&manage=1' })
      } else if (progress.can_create)
        await openBoxWishEditor(event.id, user.user.id, session.getEpoch())
      else if (!record && progress.event.phase === 'open') await openMainPage('/pages/wishes/index')
      else if (!record && user.user.verification !== 'verified')
        await uni.navigateTo({ url: '/pages/verification/index' })
      else uni.$emit('app:notice', { kind: 'error', message: '当前暂不能发起，请核对参与资格。' })
    } catch {
      uni.$emit('app:notice', { kind: 'error', message: '暂时无法打开，请重试。' })
    }
  })
}
const events = ref<BoxEvent[]>([])
const reading = ref(false)
const failed = ref(false)
const elapsed = ref(0)
const entries = computed(() =>
  events.value.map((event) => ({ event, countdown: boxCountdown(event, elapsed.value) })),
)
const monotonicNow = () => globalThis.performance?.now() ?? 0
let receivedAt = 0
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
let run = 0
const scope = useBoxScope(refresh, () => {
  globalThis.clearTimeout(timer)
  home.value = undefined
  events.value = []
  failed.value = false
})
function schedule(current: () => boolean) {
  const deadlines = entries.value.flatMap(({ countdown }) => (countdown ? [countdown.nextIn] : []))
  const next = Math.min(...deadlines)
  if (!Number.isFinite(next)) return
  if (next <= 0) {
    void refresh()
    return
  }
  timer = globalThis.setTimeout(() => {
    if (!current()) return
    // 某些小程序环境没有单调时钟，定时器实际触发后至少可推进本次等待的时长。
    elapsed.value = Math.max(elapsed.value + next, monotonicNow() - receivedAt)
    schedule(current)
  }, Math.ceil(next))
}
async function refresh() {
  if (!scope.visible()) return
  globalThis.clearTimeout(timer)
  const active = scope.active()
  const ticket = ++run
  const current = () => ticket === run && active()
  reading.value = true
  failed.value = false
  try {
    const progress = session.getToken() ? await myBoxHome() : undefined
    const rows = progress ? (progress.event ? [progress.event] : []) : await boxEvents()
    if (!current()) return
    receivedAt = monotonicNow()
    elapsed.value = 0
    home.value = progress
    events.value = rows
    schedule(current)
  } catch {
    if (!current()) return
    failed.value = true
    home.value = undefined
    events.value = []
  } finally {
    if (current()) reading.value = false
  }
}
defineExpose({ refresh, active: computed(() => !!cover.value || failed.value || reading.value) })
</script>
<template>
  <view v-if="cover || failed || reading" class="box-entry">
    <TaskBoxCover
      v-if="cover"
      :cover="cover"
      :disabled="reading || box?.current_state === 'unavailable'"
      @enter="enter(cover.event)"
    />
    <button v-else-if="failed" class="wait" @click="refresh">暂时读不到任务盒进度，点此重试</button>
    <view v-else class="wait" role="status">正在读取任务盒进度…</view>
  </view>
  <AutomaticRead :enabled="failed" :busy="reading" @read="refresh()" />
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.box-entry {
  margin-bottom: 24rpx;
}
.wait {
  @include p.cream;
  width: 100%;
  border-radius: 36rpx;
  color: #985537;
  font-size: 26rpx;
  padding: 65rpx 24rpx;
  text-align: center;
}
</style>

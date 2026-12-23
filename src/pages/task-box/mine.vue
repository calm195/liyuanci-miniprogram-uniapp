<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { ref, computed } from 'vue'
import { onLoad, onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LoginLink from '@/components/LoginLink.vue'
import { useBoxScope } from '@/composables/use-box-scope'
import { useUserStore } from '@/stores/user'
import { myBoxes, boxFailure } from '@/api/task-box'
import TaskBoxHistory from '@/components/TaskBoxHistory.vue'

import { session } from '@/utils/session'
import type { BoxHistory } from '@/types/task-box'
type Role = 'owner' | 'sender'
const tabs = [
  { key: 'owner', name: '我发起的' },
  { key: 'sender', name: '我投过的' },
] as const
const role = ref<Role>('owner')
const user = useUserStore()
const rows = ref<BoxHistory[]>([])
const total = ref(0)
const size = ref(20)
const state = () => ({ page: 1, eventId: '', eventName: '' })
const pages = ref({ owner: state(), sender: state() })
const current = computed(() => pages.value[role.value])
const error = ref('')
const busy = ref(false)
const account = computed(() => (user.validated && session.getToken() ? user.user?.id : ''))
let run = 0
let epoch = -1
onLoad((q) => {
  if (q?.role === 'sender') role.value = 'sender'
})
const scope = useBoxScope(load, clear)
function clear() {
  run++
  rows.value = []
  total.value = 0
  busy.value = false
  error.value = ''
}
const reviewing = computed(
  () => role.value === 'owner' && rows.value.some((row) => row.status === 'pending_review'),
)
async function load(background = false) {
  if (!background || epoch !== session.getEpoch()) clear()
  else error.value = ''
  if (epoch !== session.getEpoch()) {
    epoch = session.getEpoch()
    pages.value = { owner: state(), sender: state() }
  }
  if (!scope.visible() || !session.getToken()) return
  const active = scope.active()
  const ticket = ++run
  const valid = () => ticket === run && active()
  busy.value = true
  try {
    if (!account.value) await user.refresh(false, true)
    if (!valid() || !account.value) return
    const owner = account.value
    const page = await myBoxes(role.value, current.value.eventId, current.value.page)
    if (!valid() || owner !== account.value) return
    rows.value = page.items
    total.value = page.total
    size.value = page.page_size
  } catch (e) {
    if (valid()) error.value = boxFailure(e)
  } finally {
    if (valid()) busy.value = false
  }
}
function change(next: Role) {
  role.value = next
  void load()
}
function turn(step: number) {
  current.value.page = Math.max(current.value.page + step, 1)
  void load()
}
function filter(item?: BoxHistory) {
  current.value.eventId = item?.event_id || ''
  current.value.eventName = item?.event_name || ''
  current.value.page = 1
  void load()
}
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
    <view class="box-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="ui-button"
        :class="{ 'ui-button-primary': role === tab.key }"
        :aria-pressed="role === tab.key"
        @click="change(tab.key)"
      >
        {{ tab.name }}
      </button>
    </view>
    <LoginLink v-if="!account && !busy" @success="load">登录后查看我的任务盒</LoginLink>
    <template v-if="account">
      <button v-if="current.eventId" class="ui-link" @click="filter()">
        {{ current.eventName }} · 查看全部期次 ×
      </button>
      <TaskBoxHistory
        v-for="item in rows"
        :key="item.id"
        :item="item"
        :role="role"
        @filter="filter"
      />
      <text v-if="!rows.length && !busy && !error" class="ui-state">本页还没有任务盒记录。</text>
      <view v-if="current.page > 1 || total > size" class="box-tabs">
        <button class="ui-button" :disabled="busy || current.page <= 1" @click="turn(-1)">
          上一页
        </button>
        <button class="ui-button" :disabled="busy || current.page * size >= total" @click="turn(1)">
          下一页
        </button>
      </view>
    </template>
    <text v-if="busy" class="ui-state">正在核对本人记录…</text>
    <AppNotice :message="error" kind="error" />
  </AppPage>
  <AutomaticRead
    :enabled="!!error || reviewing"
    :interval="error ? 0 : 30000"
    :busy="busy"
    @read="load(true)"
  />
</template>
<style scoped>
.box-tabs {
  display: flex;
  gap: 16rpx;
  margin-bottom: 28rpx;
}
.box-tabs button {
  flex: 1;
  margin: 0;
}
</style>

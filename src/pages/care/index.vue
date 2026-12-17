<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import HelpDirectoryPanel from '@/components/HelpDirectoryPanel.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import { getCareCard } from '@/api/care'
import { listNotifications } from '@/api/chat'
import { careTarget, mergeCareNotifications, projectCareCard } from '@/utils/care'
import type { CareCard } from '@/types/care'
import type { AppNotification } from '@/types/chat'

const user = useUserStore()
const publicFirst = ref(false),
  directoryRevision = ref(0)
function showPublic() {
  uni.pageScrollTo({ selector: '#public-help', duration: 200 })
}
const id = ref('')
const card = ref<CareCard | null>(null)
const notifications = ref<AppNotification[]>([])
const cursor = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
const loaded = ref(false)
const owner = ref('')
const epoch = ref(-1)
const scoped = computed(
  () => user.validated && owner.value === user.user?.id && epoch.value === session.getEpoch(),
)
const currentCard = computed(() => (scoped.value ? card.value : null))
const rows = computed(() => (scoped.value ? notifications.value : []))
const seen = new Set<string>()
let visible = false
let generation = 0
function clear() {
  card.value = null
  notifications.value = []
  cursor.value = null
  owner.value = ''
  epoch.value = -1
  loaded.value = false
  seen.clear()
}
async function load(more = false) {
  if (more && (busy.value || !scoped.value || !cursor.value || id.value)) return
  const next = more ? cursor.value! : undefined
  const current = ++generation
  let account = user.user?.id
  const sessionEpoch = session.getEpoch()
  const isCurrent = () =>
    visible &&
    current === generation &&
    (!account || account === user.user?.id) &&
    sessionEpoch === session.getEpoch()
  if (!more) clear()
  busy.value = false
  error.value = ''
  if (config.useMock || !session.getToken()) {
    error.value = config.useMock
      ? '关怀资料需连接真实服务，合成模式不提供援助信息。'
      : '请登录后查看本人的关怀资料。'
    return
  }
  busy.value = true
  try {
    await user.refresh(false)
    if (!isCurrent()) return
    if (!user.validated || !user.user?.id) throw new Error('当前会话未校验')
    account = user.user.id
    // 不要求学生认证或普通业务写权限，受限本人仍可读取援助资料。
    if (id.value) {
      const result = await getCareCard(id.value)
      if (!isCurrent()) return
      card.value = projectCareCard(result, id.value)
    } else {
      const page = await listNotifications(next)
      if (!isCurrent()) return
      const result = mergeCareNotifications(more ? notifications.value : [], page)
      if (page.next_cursor && (page.next_cursor === next || seen.has(page.next_cursor)))
        throw new Error('关怀通知游标重复')
      if (page.next_cursor) seen.add(page.next_cursor)
      notifications.value = result
      cursor.value = page.next_cursor
    }
    owner.value = account
    epoch.value = sessionEpoch
    loaded.value = true
  } catch {
    if (!isCurrent()) return
    clear()
    error.value = '关怀资料暂不可读取，请刷新重试或从当前本人通知重新进入。'
  } finally {
    if (visible && current === generation) {
      busy.value = false
      if (!isCurrent()) clear()
    }
  }
}
function open(item: AppNotification) {
  if (busy.value || !scoped.value || !notifications.value.includes(item)) return
  const target = careTarget(item)
  if (target) uni.navigateTo({ url: `/pages/care/index?id=${encodeURIComponent(target)}` })
}
function leave() {
  visible = false
  generation++
  clear()
  busy.value = false
  error.value = ''
}
watch(
  [() => user.user?.id, () => session.getEpoch()],
  ([next, nextEpoch], [previous, previousEpoch]) => {
    // 冷启动从凭据恢复身份属于本次读取；换号或令牌代次变化必须废弃旧响应。
    if (nextEpoch === previousEpoch && !previous && next) return
    generation++
    clear()
    busy.value = false
  },
  { flush: 'sync' },
)
onLoad((query) => {
  publicFirst.value = query?.section === 'public'
  id.value = typeof query?.id === 'string' ? query.id : ''
})
onShow(() => {
  visible = true
  directoryRevision.value++
  void load()
})
onHide(leave)
onUnload(leave)
onPullDownRefresh(async () => {
  directoryRevision.value++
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
    <view v-if="publicFirst || !user.isLoggedIn" id="public-help"
      ><HelpDirectoryPanel :key="directoryRevision"
    /></view>
    <view class="ui-section ui-stack">
      <text class="ui-text-reset font-bold">我的关怀卡</text>
      <button v-if="user.isLoggedIn" class="ui-link" @click="showPublic">
        查看当前公共援助目录
      </button>
      <view class="notice">
        <text class="ui-copy"
          >平台人工处理时段为
          8:00–22:00，夜间由自动措施处理并保留待办，次日由危机处置人员接手。</text
        >
        <text class="ui-copy"
          >援助渠道的服务时间与平台人工处理时间分别说明；平台不承诺全天人工值守或首次响应时限。</text
        >
      </view>
      <LoginLink v-if="!user.isLoggedIn" class="ui-link">登录后查看本人的关怀资料</LoginLink>
      <navigator v-if="id" class="ui-link" url="/pages/care/index">查看本人关怀通知</navigator>
      <button
        v-if="user.isLoggedIn"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('pages-care-index-button-1')"
        @click="runPageAction(() => load(), 'pages-care-index-button-1')"
      >
        重新读取
      </button>
      <text v-if="busy" class="ui-copy">读取中…</text>
      <view v-if="currentCard" class="ui-section ui-stack">
        <text class="ui-text-reset font-bold">援助资料</text>
        <text class="ui-copy">{{ currentCard.resources.notice }}</text>
        <text class="ui-text-reset font-bold">24 小时援助渠道</text>
        <text class="ui-copy" selectable>{{ currentCard.resources.hotline_24_hours }}</text>
        <text class="ui-text-reset font-bold">校心理中心预约方式</text>
        <text class="ui-copy" selectable>{{ currentCard.resources.appointment }}</text>
        <text class="ui-copy" selectable>资料来源：{{ currentCard.resources.source }}</text>
        <text class="ui-copy">资料版本：{{ currentCard.resources.version }}</text>
        <text class="ui-copy">核验日期：{{ currentCard.resources.verified_at }}</text>
        <text class="ui-copy"
          >以上为该关怀卡保存的资料，请留意渠道当前说明；预约是否成功以提供方确认为准。</text
        >
      </view>
      <template v-if="!id">
        <text v-if="scoped && loaded && !rows.length" class="ui-copy"
          >当前已读取的通知中暂无关怀卡片。</text
        >
        <view v-for="(item, index) in rows" :key="item.id" class="ui-section ui-stack">
          <text class="ui-copy">关怀资料 {{ index + 1 }}</text>
          <button
            class="ui-button"
            :disabled="busy"
            :loading="isPageActionPending('pages-care-index-button-2' + ':' + item.id)"
            @click="runPageAction(() => open(item), 'pages-care-index-button-2' + ':' + item.id)"
          >
            查看当前关怀卡
          </button>
        </view>
        <button
          v-if="scoped && cursor"
          class="ui-button"
          :disabled="busy"
          :loading="isPageActionPending('pages-care-index-button-3')"
          @click="runPageAction(() => load(true), 'pages-care-index-button-3')"
        >
          继续读取通知
        </button>
      </template>
      <AppNotice :message="user.isLoggedIn ? error : ''" kind="error" />
    </view>
    <view v-if="!publicFirst && user.isLoggedIn" id="public-help"
      ><HelpDirectoryPanel :key="directoryRevision"
    /></view>
  </AppPage>
</template>

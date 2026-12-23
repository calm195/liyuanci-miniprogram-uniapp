<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  onLoad,
  onShow,
  onHide,
  onUnload,
  onPageScroll,
  onPullDownRefresh,
} from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import { listHashtags } from '@/api/hashtags'
import { useHiddenWishes } from '@/composables/use-hidden-wishes'
import { hashtagKey, hashtagDetail, hashtagSources } from '@/utils/hashtags'
import type { HashtagItem } from '@/utils/hashtags'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { displayTime } from '@/utils/time'

const name = ref('')
const { hidden } = useHiddenWishes()
const rows = ref<HashtagItem[]>([])
const items = computed(() =>
  rows.value.filter((item) => item.kind !== 'wish' || !hidden.value.has(item.id)),
)
const cursor = ref<string | null>(null)
const busy = ref(false)
const ready = ref(false)
const error = ref('')
let visible = false
let generation = 0
let pages = 0
let displayedPages = 1
let scrollTop = 0
let retryMore = false
let seen = new Set<string>()
function clear() {
  generation++
  rows.value = []
  cursor.value = null
  ready.value = false
  busy.value = false
  error.value = ''
  pages = 0
  retryMore = false
  seen = new Set()
}
async function load(more = false, depth = 1) {
  if (!visible || !name.value || busy.value || (more && !cursor.value)) return
  if (!more) clear()
  const current = ++generation
  const epoch = session.getEpoch()
  const active = () => visible && generation === current && session.getEpoch() === epoch
  busy.value = true
  error.value = ''
  try {
    const merged = new Map(rows.value.map((item) => [item.kind + ':' + item.id, item]))
    let addedVisible = false
    do {
      const page = await listHashtags(name.value, cursor.value || undefined)
      if (!active()) return
      if (page.next_cursor && seen.has(page.next_cursor)) throw new RequestError('列表位置无效', -3)
      if (page.next_cursor) seen.add(page.next_cursor)
      for (const item of page.items) {
        const key = item.kind + ':' + item.id
        if (!merged.has(key) && (item.kind !== 'wish' || !hidden.value.has(item.id)))
          addedVisible = true
        merged.set(key, item)
      }
      cursor.value = page.next_cursor
      rows.value = [...merged.values()]
      pages++
      ready.value = true
      // 过滤本机隐藏项之后，仍有后续游标时继续查找可见内容。
    } while (cursor.value && (!addedVisible || pages < depth))
    displayedPages = pages
  } catch (failure) {
    if (!active()) return
    const invalidCursor =
      failure instanceof RequestError && (failure.statusCode === 400 || failure.code === -3)
    if (failure instanceof RequestError && [401, 403, 404].includes(failure.statusCode)) {
      clear()
      displayedPages = 1
      scrollTop = 0
    }
    retryMore = !invalidCursor && !!cursor.value
    error.value = invalidCursor ? '列表位置已变化，请稍后查看。' : '话题暂时无法读取，请重试。'
  } finally {
    if (active()) busy.value = false
  }
}
function leave() {
  visible = false
  if (pages) displayedPages = pages
  clear()
}
async function enter() {
  visible = true
  const top = scrollTop
  const epoch = session.getEpoch()
  const loading = load(false, displayedPages)
  const current = generation
  await loading
  await nextTick()
  // 详情返回后重读公开数据，只有本次读取仍对应当前页面和会话时才恢复位置。
  if (visible && ready.value && top > 0 && current === generation && epoch === session.getEpoch()) {
    uni.pageScrollTo({ scrollTop: top, duration: 0 })
  }
}
onLoad((query) => {
  if (typeof query?.tag !== 'string') return
  try {
    const value = decodeURIComponent(query.tag)
    if (hashtagKey(value)) name.value = value
  } catch {
    /* 非法深链展示可读的参数提示。 */
  }
})
onShow(() => void enter())
onHide(leave)
onUnload(leave)
onPageScroll((event) => {
  if (visible && ready.value && !busy.value) scrollTop = event.scrollTop
})
onPullDownRefresh(async () => {
  try {
    scrollTop = 0
    displayedPages = 1
    if (busy.value) clear()
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
watch(
  () => session.getEpoch(),
  () => {
    clear()
    displayedPages = 1
    scrollTop = 0
    if (visible) void load()
  },
  { flush: 'sync' },
)
</script>
<template>
  <AppPage responsive-padding>
    <view class="topic-heading">
      <text role="heading" aria-level="1">{{ name ? '#' + hashtagKey(name) : '话题不可用' }}</text>
    </view>
    <text v-if="!name" class="ui-copy">这个标签无法识别，请返回原帖重新打开。</text>
    <text v-if="items.length" class="topic-sort ui-meta">按发布时间排序</text>
    <navigator
      v-for="item in items"
      :key="item.kind + ':' + item.id"
      class="topic-card"
      :url="hashtagDetail(item)"
    >
      <view class="topic-meta">
        <view class="topic-source">
          <view class="source-dot" :class="'source-' + item.kind" aria-hidden="true" />
          <text>{{ hashtagSources[item.kind] }}</text>
        </view>
        <text v-if="item.author_label">{{ item.author_label }}</text>
        <text class="topic-time">{{ displayTime(item.published_at) }}</text>
      </view>
      <text v-if="item.title" class="topic-title">{{ item.title }}</text>
      <text v-if="item.summary" class="ui-copy">{{ item.summary }}</text>
    </navigator>
    <text v-if="busy" class="ui-meta">正在读取话题…</text>
    <text v-else-if="ready && !items.length && !error" class="ui-copy">这个标签还没有公开内容</text>
    <AppNotice :message="error" kind="error" floating-only />
    <AutomaticRead
      scope="hashtags/index"
      :enabled="!!error"
      :busy="!!busy"
      @read="load(retryMore)"
    />
    <button v-if="cursor && !error" class="ui-button" :disabled="busy" @click="load(true)">
      继续加载
    </button>
  </AppPage>
</template>
<style scoped>
.topic-heading {
  margin-bottom: 24rpx;
  padding: 28rpx;
  border: 1px solid var(--theme-line);
  border-radius: 24rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
  font-size: 46rpx;
  font-weight: 700;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.page .topic-sort {
  margin-bottom: 14rpx;
}
.topic-card {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  background: var(--theme-surface);
  color: var(--theme-ink);
  border: 1px solid var(--theme-line);
  border-radius: 28rpx;
  padding: 28rpx;
  margin: 0 0 18rpx;
  overflow-wrap: anywhere;
}
.topic-title {
  font-size: 32rpx;
  font-weight: 650;
  line-height: 1.45;
}
.topic-meta {
  display: flex;
  align-items: center;
  gap: 6rpx 14rpx;
  flex-wrap: wrap;
  color: var(--theme-muted);
  font-size: 24rpx;
}
.topic-source {
  display: inline-flex;
  align-items: center;
  gap: 8rpx;
  font-weight: 650;
}
.source-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
}
.source-wish {
  background: #559572;
}
.source-whisper {
  background: #9d87ae;
}
.source-story {
  background: #c68f5f;
}
.topic-time {
  margin-left: auto;
}
</style>

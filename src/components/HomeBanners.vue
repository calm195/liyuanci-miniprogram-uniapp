<script setup lang="ts">
defineProps<{ boxLayout?: boolean }>()
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  getHomeBanner,
  getHomeBanners,
  getHomeHero,
  type BannerTarget,
  type HomeBanner,
  type HomeHero as HeroConfig,
} from '@/api/events'
import HomeHero from '@/components/HomeHero.vue'
import { config } from '@/config'
import { communityImageUrl } from '@/utils/guide-images'
import { openBannerTarget } from '@/utils/event-destination'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'

type BannerRow = HomeBanner & { imageSrc: string; loadId: number }
const rows = ref<BannerRow[]>([])
const hero = ref<(HeroConfig & { loadId: number }) | null>(null)
const unavailable = ref(new Set<string>())
const current = ref(0)
const opening = ref(false)
const activeRows = computed(() => rows.value.filter((row) => !unavailable.value.has(row.id)))
let generation = 0
let heroGeneration = 0
let clickGeneration = 0
let visible = false

function invalidateClick() {
  clickGeneration++
  opening.value = false
}

function invalidate() {
  generation++
  heroGeneration++
  invalidateClick()
}
function hide() {
  visible = false
  invalidate()
}
function show() {
  visible = true
  return refresh()
}
onUnmounted(hide)
watch(
  () => session.getEpoch(),
  () => {
    invalidate()
    if (visible) void refresh()
  },
  { flush: 'sync' },
)

watch(activeRows, () => {
  if (current.value > activeRows.value.length) current.value = 0
})

function targetValue(target: BannerTarget | null | undefined) {
  switch (target?.kind) {
    case 'event':
      return target.event_id
    case 'article':
      return target.article_url
    case 'profile':
      return target.original_id
  }
}
function validBanner(row: HomeBanner | null | undefined): row is HomeBanner {
  if (!row || typeof row.id !== 'string' || !row.id) return false
  const target = targetValue(row.target)
  return (
    Number.isSafeInteger(row.version) &&
    row.version > 0 &&
    typeof target === 'string' &&
    target.trim().length > 0
  )
}
async function refreshBanners() {
  const run = ++generation
  try {
    const result = await getHomeBanners()
    if (!visible || run !== generation) return
    rows.value = result.items.flatMap((row) => {
      if (!validBanner(row)) return []
      const imageSrc = typeof row.image_url === 'string' ? communityImageUrl(row.image_url) : ''
      return imageSrc ? [{ ...row, imageSrc, loadId: run }] : []
    })
    unavailable.value = new Set()
  } catch {
    if (visible && run === generation) rows.value = []
  }
}

async function refreshHero() {
  const run = ++heroGeneration
  try {
    const result = await getHomeHero()
    if (visible && run === heroGeneration) hero.value = result ? { ...result, loadId: run } : null
  } catch {
    if (visible && run === heroGeneration) hero.value = null
  }
}

async function refresh() {
  if (!visible || config.useMock) return
  // 开始读取时即取消旧点击，即使列表尚未到达，旧入口也不能打开。
  invalidateClick()
  await Promise.all([refreshBanners(), refreshHero()])
}

function failed(row: BannerRow) {
  if (!visible || !rows.value.includes(row)) return
  unavailable.value = new Set([...unavailable.value, row.id])
}

async function visit(shown: BannerRow) {
  if (!visible || opening.value || shown.loadId !== generation || !activeRows.value.includes(shown))
    return
  const run = ++clickGeneration
  const epoch = session.getEpoch()
  const currentClick = () => visible && run === clickGeneration && epoch === session.getEpoch()
  const sameCard = () =>
    currentClick() && shown.loadId === generation && activeRows.value.includes(shown)
  const changed = async () => {
    failed(shown)
    // 错误来自本次有效点击。只刷新入口，保留这次重选提示的归属。
    await refreshBanners()
    if (currentClick())
      uni.$emit('app:notice', { message: '首页入口已更新，请重新选择。', kind: 'error' })
  }
  opening.value = true
  try {
    const fresh = await getHomeBanner(shown.id)
    if (!sameCard()) return
    if (
      !validBanner(fresh) ||
      fresh.id !== shown.id ||
      fresh.version !== shown.version ||
      fresh.target.kind !== shown.target.kind ||
      targetValue(fresh.target) !== targetValue(shown.target)
    ) {
      await changed()
      return
    }
    await openBannerTarget(fresh.target)
  } catch (failure) {
    if (!sameCard()) return
    if (failure instanceof RequestError && [404, 410].includes(failure.statusCode)) {
      await changed()
      return
    }
    uni.$emit('app:notice', {
      message: failure instanceof Error ? failure.message : '暂时无法打开，请重试。',
      kind: 'error',
    })
  } finally {
    if (currentClick()) opening.value = false
  }
}

defineExpose({ show, hide, refresh })
</script>

<template>
  <view class="banner-area" :class="{ festival: boxLayout }">
    <swiper
      v-if="activeRows.length"
      class="banner-swiper"
      :current="current"
      :autoplay="!opening"
      :interval="5500"
      :duration="300"
      indicator-dots
      circular
      @change="current = $event.detail.current"
    >
      <swiper-item><HomeHero :box-layout="boxLayout" :custom="hero" /></swiper-item>
      <swiper-item v-for="row in activeRows" :key="row.id + ':' + row.loadId">
        <view
          class="banner-card"
          role="link"
          :aria-label="row.title"
          @click="runPageAction(() => void visit(row), 'home-banner-open', false)"
        >
          <image :src="row.imageSrc" mode="aspectFill" @error="failed(row)" />
          <view class="banner-title"
            ><text>{{ row.title }}</text></view
          >
        </view>
      </swiper-item>
    </swiper>
    <HomeHero v-else :box-layout="boxLayout" :custom="hero" />
  </view>
</template>

<style scoped>
.banner-area {
  position: relative;
  margin-bottom: 12rpx;
}
.banner-swiper,
.banner-card {
  height: 340rpx;
  border-radius: 30rpx;
  overflow: hidden;
}
.banner-card {
  position: relative;
  background: var(--theme-peach);
}
.banner-card image {
  width: 100%;
  height: 100%;
}
.banner-title {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  margin: 0;
  padding: 24rpx 24rpx 48rpx;
  background: linear-gradient(transparent, #172035cc);
  color: white;
  font-size: 32rpx;
  font-weight: 650;
  line-height: 1.35;
}
.banner-title text {
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  word-break: break-word;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.festival {
  margin-bottom: 0;
}
.festival .banner-swiper,
.festival .banner-card {
  height: 344rpx;
  border-radius: 36rpx;
}
</style>

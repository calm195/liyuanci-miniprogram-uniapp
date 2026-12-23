<script setup lang="ts">
import { computed, getCurrentInstance, onMounted, onUnmounted, ref } from 'vue'
import type { HomeHero } from '@/api/events'
import { communityImageUrl } from '@/utils/guide-images'

const props = defineProps<{
  boxLayout?: boolean
  custom?: (HomeHero & { loadId: number }) | null
}>()
const loaded = ref<number>()
const failed = ref<number>()
const component = getCurrentInstance()?.proxy
const placement = ref<{ loadId: number; style: string }>()
let natural: { loadId: number; width: number; height: number } | undefined
let measurement = 0
const customVisible = computed(
  () => !!props.custom && loaded.value === props.custom.loadId && failed.value !== loaded.value,
)
const customImages = computed(() => {
  const custom = props.custom
  if (!custom || custom.loadId === failed.value) return []
  const src = communityImageUrl(custom.image_url)
  const style = placement.value?.loadId === custom.loadId ? placement.value.style : ''
  // 用按请求标识的节点隔离原生图片事件，旧节点的回调不能提交新图文。
  return src ? [{ src, loadId: custom.loadId, style }] : []
})

type HeroImageTarget = { dataset?: { loadId?: number | string } }
type HeroImageEvent = { currentTarget: unknown; detail?: { width: number; height: number } }
function imageLoadId(event: HeroImageEvent) {
  return Number((event.currentTarget as HeroImageTarget | null)?.dataset?.loadId)
}
function ready(event: HeroImageEvent) {
  const loadId = imageLoadId(event)
  if (loadId !== props.custom?.loadId || failed.value === loadId) return
  const { width = 0, height = 0 } = event.detail ?? {}
  const crop = props.custom.crop
  if (
    component &&
    width > 0 &&
    height > 0 &&
    crop &&
    (crop.x !== 50 || crop.y !== 50 || crop.scale !== 1)
  ) {
    natural = { loadId, width, height }
    measure()
  } else loaded.value = loadId
}

function measure() {
  const image = natural
  const custom = props.custom
  const crop = custom?.crop
  if (!component || !image || !crop || custom.loadId !== image.loadId) return
  const run = ++measurement
  uni
    .createSelectorQuery()
    .in(component)
    .select('.home-hero')
    .boundingClientRect((frame) => {
      if (
        run !== measurement ||
        image.loadId !== props.custom?.loadId ||
        failed.value === image.loadId
      )
        return
      const box = Array.isArray(frame) ? undefined : frame
      const { width: frameWidth = 0, height: frameHeight = 0 } = box ?? {}
      if (frameWidth > 0 && frameHeight > 0) {
        // 用实际容器计算 cover 后的取景。缩放以选定焦点为原点，与后台预览同一坐标口径。
        const scale = Math.max(frameWidth / image.width, frameHeight / image.height) * crop.scale
        const width = image.width * scale
        const height = image.height * scale
        const left = ((frameWidth - width) * crop.x) / 100
        const top = ((frameHeight - height) * crop.y) / 100
        placement.value = {
          loadId: image.loadId,
          style: `width:${width}px;height:${height}px;left:${left}px;top:${top}px`,
        }
      }
      loaded.value = image.loadId
    })
    .exec()
}

onMounted(() => uni.onWindowResize?.(measure))
onUnmounted(() => {
  measurement++
  uni.offWindowResize?.(measure)
})
function unavailable(event: HeroImageEvent) {
  const loadId = imageLoadId(event)
  if (loadId === props.custom?.loadId) failed.value = loadId
}
</script>

<template>
  <view class="home-hero" :class="{ festival: boxLayout && !customVisible }">
    <image
      v-if="!customVisible"
      src="/static/illustrations/pond.jpg"
      mode="aspectFill"
      class="home-hero-art"
    />
    <image
      v-for="image in customImages"
      :key="image.loadId"
      :src="image.src"
      :data-load-id="image.loadId"
      :mode="image.style ? 'scaleToFill' : 'aspectFill'"
      class="home-hero-art"
      :class="{ waiting: !customVisible, 'is-adjusted': image.style }"
      :style="image.style"
      @load="ready"
      @error="unavailable"
    />
    <view v-if="custom && customVisible" class="home-hero-copy">
      <text class="home-hero-kicker">{{ custom.kicker }}</text>
      <text class="home-hero-title">{{ custom.title }}</text>
      <text class="home-hero-subtitle">{{ custom.subtitle }}</text>
    </view>
    <view v-else class="home-hero-copy"
      ><view v-if="boxLayout" class="mist" />
      <text class="home-hero-kicker">鲤愿池 · 把善意交给彼此</text>
      <text class="home-hero-title">{{
        (boxLayout ? '小心愿' : '小小心愿') + '，\n也值得被看见。'
      }}</text>
      <text class="home-hero-subtitle">许愿有人应，悄悄话有人听。</text>
    </view>
  </view>
</template>

<style scoped>
.home-hero {
  position: relative;
  height: 340rpx;
  overflow: hidden;
  border-radius: 30rpx;
  background: #ffecdb;
}
.home-hero-art {
  position: absolute;
  width: 100%;
  height: 100%;
  inset: 0;
  opacity: 0.72;
}
.home-hero-art.waiting {
  opacity: 0;
}
.home-hero-art.is-adjusted {
  right: auto;
  bottom: auto;
}
.home-hero-copy {
  position: relative;
  padding: 40rpx 32rpx;
  color: #091d3d;
}
.home-hero-kicker,
.home-hero-title,
.home-hero-subtitle {
  display: -webkit-box;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
}
.home-hero-kicker {
  font-size: 20rpx;
  line-height: 1.5;
  margin: 0 0 12rpx;
  -webkit-line-clamp: 1;
}
.home-hero-title {
  font-size: 46rpx;
  line-height: 1.35;
  font-weight: 700;
  margin: 0;
  -webkit-line-clamp: 3;
}
.home-hero-subtitle {
  font-size: 24rpx;
  line-height: 1.5;
  margin: 18rpx 0 0;
  -webkit-line-clamp: 1;
}
.home-hero.festival {
  position: relative;
  overflow: hidden;
  border-radius: 36rpx;
  height: 344rpx;
  background: #fdfbf6;
  border: 2rpx solid #f1e6d8;
}
.festival .home-hero-art,
.mist {
  position: absolute;
}
.festival .home-hero-art {
  inset: auto;
  width: 1152rpx;
  height: 540rpx;
  left: -385rpx;
  top: -174rpx;
  opacity: 0.73;
  filter: saturate(0.59);
}
.mist {
  inset: 0;
  background: linear-gradient(
    90deg,
    #fdfbf6 6%,
    #fbf7ef 37%,
    rgba(250, 246, 238, 0.18) 61%,
    #faf5ef11
  );
}
.festival .home-hero-copy {
  height: 100%;
  position: relative;
  padding: 32rpx;
  font-size: 20rpx;
  line-height: 32rpx;
  color: #8c7765;
}
.festival .home-hero-title {
  margin: 16rpx 0 18rpx;
  font-size: 49rpx;
  text-shadow: 0.6rpx 0 currentColor;
  font-weight: 800;
  line-height: 62rpx;
  color: #202a33;
  white-space: pre-line;
  letter-spacing: -1rpx;
}
.festival .home-hero-subtitle {
  font-size: 24rpx;
  color: #8b7f72;
}
.festival text {
  position: relative;
}
.festival .home-hero-kicker {
  line-height: 32rpx;
  margin: 0;
}
</style>

<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { nextTick, onUnmounted, ref } from 'vue'

const props = defineProps<{
  slides: { id: string; path: string; state?: 'idle' | 'loading' | 'ready' | 'failed' }[]
  current: number
  originalPath?: string
  openingOriginal?: boolean
  canViewOriginal?: boolean
  tapToClose?: boolean
}>()
const emit = defineEmits<{
  close: []
  change: [index: number]
  retry: [index: number]
  'image-error': [index: number]
  'view-original': []
  'return-from-original': []
  'original-error': []
}>()

const shown = ref(true)
const zoomed = ref<Record<string, boolean>>({})
let leaving: 'gallery' | 'original' | undefined
let mounted = true
let nativeContainer = false
// #ifdef MP-WEIXIN
nativeContainer = true
// #endif

onUnmounted(() => {
  mounted = false
})

function close() {
  if (leaving) return
  if (props.originalPath) emit('return-from-original')
  else if (nativeContainer) beforeLeave()
  else emit('close')
}

function tapImage(id: string) {
  if (props.tapToClose && !zoomed.value[id]) close()
}

function beforeLeave() {
  if (leaving) return
  leaving = props.originalPath ? 'original' : 'gallery'
  shown.value = false
}

async function afterLeave() {
  if (!leaving || !mounted) return
  const layer = leaving
  leaving = undefined
  if (layer === 'gallery') {
    emit('close')
    return
  }
  // 微信返回先关闭当前容器。原图退出后重新显示同一个容器，保留原来的预览位置。
  emit('return-from-original')
  await nextTick()
  if (mounted) shown.value = true
}

function changeSlide(event: { detail: { current: number } }) {
  const index = event.detail.current
  if (!props.originalPath && !leaving && index !== props.current && props.slides[index])
    emit('change', index)
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-container
    :show="shown"
    :duration="0"
    :z-index="1000"
    custom-style="height: 100%; background: #111;"
    @beforeleave="beforeLeave"
    @afterleave="afterLeave"
  >
    <!-- #endif -->
    <view class="image-viewer" @click.stop @touchmove.stop>
      <AutomaticRead
        :enabled="
          shown && !originalPath && slides[current]?.state === 'failed' && !slides[current]?.path
        "
        :busy="slides[current]?.state === 'loading'"
        @read="emit('retry', current)"
      />
      <swiper v-show="!originalPath" class="viewer-stage" :current="current" @change="changeSlide">
        <swiper-item v-for="(item, index) in slides" :key="item.id" class="viewer-slide">
          <movable-area v-if="item.path" class="viewer-image">
            <movable-view
              :direction="zoomed[item.id] ? 'all' : 'none'"
              scale
              :scale-min="1"
              :scale-max="3"
              class="viewer-image"
              @scale="zoomed[item.id] = $event.detail.scale > 1.01"
            >
              <image
                :src="item.path"
                mode="aspectFit"
                @click.stop="tapImage(item.id)"
                @error="emit('image-error', index)"
              />
            </movable-view>
          </movable-area>
          <text v-else-if="item.state === 'failed'">图片暂不可用</text>
          <text v-else-if="item.state === 'loading'">正在加载大图…</text>
        </swiper-item>
      </swiper>
      <view v-if="originalPath" class="viewer-stage">
        <movable-area class="viewer-image">
          <movable-view direction="all" scale :scale-min="1" :scale-max="3" class="viewer-image">
            <image :src="originalPath" mode="aspectFit" @error="emit('original-error')" />
          </movable-view>
        </movable-area>
      </view>
      <view v-if="originalPath" class="viewer-actions">
        <button class="viewer-button" @click.stop="close">返回图片列表</button>
      </view>
      <view v-else class="viewer-actions">
        <button class="viewer-button" @click.stop="close">关闭</button>
        <text class="viewer-counter">{{ current + 1 }} / {{ slides.length }}</text>
        <button
          v-if="canViewOriginal"
          class="viewer-button"
          :disabled="openingOriginal"
          @click.stop="emit('view-original')"
        >
          {{ openingOriginal ? '正在加载' : '查看原图' }}
        </button>
      </view>
    </view>
    <!-- #ifdef MP-WEIXIN -->
  </page-container>
  <!-- #endif -->
</template>

<style scoped>
.image-viewer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  background: #111;
  color: #fff;
}
.viewer-stage {
  flex: 1;
  min-height: 0;
  width: 100%;
}
.viewer-slide {
  display: flex;
  align-items: center;
  justify-content: center;
}
.viewer-image,
.viewer-image image {
  width: 100%;
  height: 100%;
}
.viewer-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  padding-bottom: calc(8px + env(safe-area-inset-bottom));
  background: #181818;
}
.viewer-counter {
  min-width: 48px;
  text-align: center;
  font-size: 14px;
}
.viewer-button {
  flex: 1;
  min-height: 48px;
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: 10px;
  background: #333;
  color: #fff;
  font-size: 16px;
  line-height: 48px;
}
.viewer-slide .viewer-button {
  flex: none;
  padding: 0 16px;
}
.viewer-button[disabled] {
  background: #292929;
  color: #ccc;
}
</style>

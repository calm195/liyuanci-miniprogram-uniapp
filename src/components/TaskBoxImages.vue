<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { feedbackImage, releaseBoxImage } from '@/api/task-box'
import type { BoxFeedback } from '@/types/task-box'
import { session } from '@/utils/session'
import ImageViewer from '@/components/ImageViewer.vue'
import type { ImageDownload } from '@/utils/image-download-queue'

const props = defineProps<{ feedback: BoxFeedback; anonymous?: boolean }>()
const thumbs = ref<Record<string, string>>({})
const index = ref<number>()
const slides = ref<{ id: string; path: string; state: 'loading' | 'ready' | 'failed' }[]>([])
const original = ref('')
const loading = ref(false)
const error = ref('')
const thumbnails = new Set<ImageDownload>()
const previews = new Set<ImageDownload>()
let run = 0
let previewRun = 0
function close() {
  previewRun++
  previews.forEach((item) => item.cancel())
  previews.clear()
  index.value = undefined
  slides.value.forEach((s) => releaseBoxImage(s.path))
  slides.value = []
  releaseBoxImage(original.value)
  original.value = ''
  loading.value = false
  error.value = ''
}
function clear() {
  run++
  close()
  thumbnails.forEach((item) => item.cancel())
  thumbnails.clear()
  Object.values(thumbs.value).forEach(releaseBoxImage)
  thumbs.value = {}
}
async function load(id: string, variant: 'thumbnail' | 'preview' | 'original') {
  const current = run
  const preview = previewRun
  const ticket = feedbackImage(props.feedback, id, variant, !!props.anonymous)
  const running = variant === 'thumbnail' ? thumbnails : previews
  running.add(ticket)
  const active = () => current === run && (variant === 'thumbnail' || preview === previewRun)
  try {
    const path = await ticket.promise
    if (!active()) {
      releaseBoxImage(path)
      return
    }
    if (variant === 'thumbnail') thumbs.value[id] = path
    else if (variant === 'original') {
      if (index.value !== undefined && slides.value[index.value]?.id === id) original.value = path
      else releaseBoxImage(path)
    } else {
      const slide = slides.value.find((item) => item.id === id)
      if (slide) {
        slide.path = path
        slide.state = 'ready'
      }
    }
  } catch {
    if (!active()) return
    const slide = slides.value.find((item) => item.id === id)
    if (variant === 'preview' && slide) slide.state = 'failed'
    else error.value = '图片暂不可查看。'
  } finally {
    if (variant === 'original' && active()) loading.value = false
    running.delete(ticket)
  }
}
function open(current: number) {
  close()
  index.value = current
  slides.value = props.feedback.image_ids.map((id) => ({ id, path: '', state: 'loading' }))
  slides.value.forEach((item) => void load(item.id, 'preview'))
}
function viewOriginal() {
  if (index.value === undefined || loading.value) return
  const id = slides.value[index.value]?.id
  if (!id) return
  loading.value = true
  void load(id, 'original')
}
function returnToPreview() {
  releaseBoxImage(original.value)
  original.value = ''
}
watch(
  [() => props.feedback, () => props.anonymous],
  ([feedback]) => {
    clear()
    feedback.image_ids.forEach((id) => void load(id, 'thumbnail'))
  },
  { immediate: true },
)
watch(() => session.getEpoch(), clear, { flush: 'sync' })
onUnmounted(clear)
</script>
<template>
  <view class="box-images">
    <button
      v-for="(id, i) in feedback.image_ids"
      :key="id"
      class="box-image"
      :aria-label="'查看第' + (i + 1) + '张反馈图'"
      @click="open(i)"
    >
      <image v-if="thumbs[id]" :src="thumbs[id]" mode="aspectFill" />
      <text v-else>查看</text>
    </button>
  </view>
  <AppNotice :message="error" kind="error" />
  <ImageViewer
    v-if="index !== undefined"
    :slides="slides"
    :current="index"
    :opening-original="loading"
    :original-path="original"
    can-view-original
    tap-to-close
    @change="index = $event"
    @retry="open($event)"
    @image-error="error = '图片读取失败'"
    @view-original="viewOriginal"
    @return-from-original="returnToPreview"
    @original-error="returnToPreview"
    @close="close"
  />
</template>
<style scoped>
.box-images {
  display: flex;
  gap: 10rpx;
  margin: 12rpx 0;
}
.box-image {
  flex: 1;
  max-width: 32%;
  height: 150rpx;
  margin: 0;
  padding: 0;
  border-radius: 18rpx;
  overflow: hidden;
}
.box-image image {
  width: 100%;
  height: 100%;
}
</style>

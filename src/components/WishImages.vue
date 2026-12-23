<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { getCurrentInstance, onMounted, onUnmounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import ImageViewer from '@/components/ImageViewer.vue'
import { requestWishImage, wishPreviewRevision } from '@/api/wish-images'
import {
  requestWhisperImage,
  whisperPreviewRevision,
  type WhisperImagePost,
} from '@/api/whisper-images'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import type { ImageDownload } from '@/utils/image-download-queue'
import type { WishImage } from '@/types/wish'
const props = defineProps<{
  images: Pick<WishImage, 'id'>[]
  wishId?: string
  compact?: boolean
  whisperPost?: WhisperImagePost
  privateWhisper?: boolean
  anonymous?: boolean
}>()
const paths = ref<{ id: string; path: string }[]>([])
const failed = ref(false)
const gallery = ref<{ id: string; path: string; state: 'idle' | 'loading' | 'ready' | 'failed' }[]>(
  [],
)
const currentSlide = ref(0)
const openingOriginal = ref(false)
const originalPath = ref('')
const instance = getCurrentInstance()
const downloads = new Set<ImageDownload>()
const previewDownloads = new Set<ImageDownload>()
const previewFiles = new Map<string, { revision: string; path: string }>()
let previewGeneration = 0
let generation = 0
let mounted = false
let active = true
let visible = false
let observation = 0
let observer: ReturnType<typeof uni.createIntersectionObserver> | undefined

function download(id: string, variant: 'original' | 'thumbnail' | 'preview', revision?: string) {
  return props.whisperPost || props.privateWhisper
    ? requestWhisperImage(id, props.whisperPost, variant, props.anonymous, revision)
    : requestWishImage(id, props.wishId, variant === 'original' ? undefined : variant, revision)
}

function clear() {
  generation++
  for (const download of downloads) download.cancel()
  downloads.clear()
  paths.value = []
  failed.value = false
  closePreview()
  previewFiles.clear()
}

const reading = ref(false)
function load() {
  clear()
  if (!active || !visible) return
  const current = generation
  const selected = props.compact ? props.images.slice(0, 1) : props.images
  reading.value = !!selected.length
  paths.value = selected.map((item) => ({ id: item.id, path: '' }))
  for (const item of selected) {
    const task = download(item.id, 'thumbnail')
    downloads.add(task)
    void task.promise.then(
      (path) => {
        downloads.delete(task)
        if (current !== generation) return
        if (!downloads.size) reading.value = false
        paths.value = paths.value.map((entry) =>
          entry.id === item.id ? { ...entry, path } : entry,
        )
      },
      () => {
        if (current !== generation) return
        // 任一来源失效都清除同组预览，避免先完成的图片在撤权后继续展示。
        clear()
        reading.value = false
        failed.value = true
      },
    )
  }
}

function stopObserving() {
  observation++
  observer?.disconnect()
  observer = undefined
}

function observe() {
  stopObserving()
  if (!mounted || !active) return
  const current = observation
  visible = false
  if (!instance?.proxy || typeof uni.createIntersectionObserver !== 'function') {
    visible = true
    load()
    return
  }
  observer = uni.createIntersectionObserver(instance.proxy)
  observer.relativeToViewport({ top: 200, bottom: 200 }).observe('.wish-images', (entry) => {
    if (current !== observation || entry.intersectionRatio <= 0 || visible || !active) return
    visible = true
    stopObserving()
    load()
  })
}

watch(
  [
    () => props.images,
    () => props.wishId,
    () => props.compact,
    () => props.whisperPost?.id,
    () => props.whisperPost?.version,
    () => props.privateWhisper,
    () => props.anonymous,
    () => session.getEpoch(),
  ],
  () => {
    clear()
    if (visible) load()
  },
  { flush: 'sync' },
)
onMounted(() => {
  mounted = true
  observe()
})
onHide(() => {
  active = false
  visible = false
  stopObserving()
  clear()
})
onShow(() => {
  active = true
  observe()
})
onUnmounted(() => {
  active = false
  stopObserving()
  clear()
})

function closePreview() {
  previewGeneration++
  for (const task of previewDownloads) task.cancel()
  previewDownloads.clear()
  gallery.value = []
  openingOriginal.value = false
  originalPath.value = ''
}

function exists(path: string) {
  if (typeof uni.getFileSystemManager !== 'function') return Promise.resolve(false)
  return new Promise<boolean>((resolve) =>
    uni
      .getFileSystemManager()
      .access({ path, success: () => resolve(true), fail: () => resolve(false) }),
  )
}

async function loadSlide(index: number) {
  const item = gallery.value[index]
  if (!item || item.state === 'loading' || item.state === 'ready') return
  const current = previewGeneration
  item.state = 'loading'
  let task: ImageDownload | undefined
  try {
    const cached = previewFiles.get(item.id)
    let revision: string | undefined
    try {
      const result =
        props.whisperPost || props.privateWhisper
          ? await whisperPreviewRevision(item.id, props.whisperPost, props.anonymous)
          : await wishPreviewRevision(item.id, props.wishId)
      if (/^[a-f0-9]{64}$/.test(result?.revision)) revision = result.revision
    } catch (failure) {
      if (current !== previewGeneration) return
      previewFiles.delete(item.id)
      if (!(failure instanceof RequestError) || ![200, 400, 404].includes(failure.statusCode))
        throw failure
      // 旧 API 可能不识别元数据参数。回到受控读图请求，始终丢弃已有缓存。
    }
    if (current !== previewGeneration) return
    if (revision && cached?.revision === revision && (await exists(cached.path))) {
      if (current !== previewGeneration) return
      item.path = cached.path
    } else {
      if (current !== previewGeneration) return
      previewFiles.delete(item.id)
      task = download(item.id, 'preview', revision)
      previewDownloads.add(task)
      const path = await task.promise
      if (current !== previewGeneration) return
      item.path = path
      if (revision) previewFiles.set(item.id, { revision, path })
    }
    item.state = 'ready'
  } catch {
    if (current === previewGeneration) {
      item.state = 'failed'
      previewFiles.delete(item.id)
    }
  } finally {
    if (task) previewDownloads.delete(task)
  }
}

async function openSlide(index: number) {
  currentSlide.value = index
  const current = previewGeneration
  await loadSlide(index)
  if (current !== previewGeneration || currentSlide.value !== index) return
  for (const neighbor of [index - 1, index + 1]) {
    if (gallery.value[neighbor]?.state === 'idle') void loadSlide(neighbor)
  }
}

function preview(id: string) {
  const selected = props.compact ? props.images.slice(0, 1) : props.images
  const position = selected.findIndex((image) => image.id === id)
  if (position < 0) return
  closePreview()
  gallery.value = selected.map((image) => ({ id: image.id, path: '', state: 'idle' }))
  return openSlide(position)
}

function slideFileFailed(index: number) {
  const item = gallery.value[index]
  if (!item) return
  previewFiles.delete(item.id)
  item.path = ''
  item.state = 'failed'
}

function returnFromOriginal() {
  originalPath.value = ''
}

function originalFailed() {
  returnFromOriginal()
  uni.$emit('app:notice', { message: '原图暂不可查看，请重试', kind: 'error' })
}

async function viewOriginal() {
  const item = gallery.value[currentSlide.value]
  if (!item || openingOriginal.value) return
  const current = previewGeneration
  openingOriginal.value = true
  const task = download(item.id, 'original')
  previewDownloads.add(task)
  try {
    const path = await task.promise
    if (current === previewGeneration && gallery.value[currentSlide.value]?.id === item.id)
      originalPath.value = path
  } catch {
    if (current === previewGeneration && gallery.value[currentSlide.value]?.id === item.id)
      originalFailed()
  } finally {
    previewDownloads.delete(task)
    if (current === previewGeneration) openingOriginal.value = false
  }
}
</script>
<template>
  <view class="wish-images" :class="{ compact }"
    ><view v-for="item in paths" :key="item.id" class="image-slot"
      ><image
        v-if="item.path"
        :src="item.path"
        mode="aspectFill"
        @click.stop="preview(item.id)"
        @error="failed = true" /></view
    ><text v-if="failed" class="image-retry">图片暂不可用</text></view
  >
  <ImageViewer
    v-if="gallery.length"
    :slides="gallery"
    :current="currentSlide"
    :original-path="originalPath"
    :opening-original="openingOriginal"
    can-view-original
    @close="closePreview"
    @change="openSlide"
    @retry="loadSlide"
    @image-error="slideFileFailed"
    @view-original="viewOriginal"
    @return-from-original="returnFromOriginal"
    @original-error="originalFailed"
  />
  <AutomaticRead :enabled="failed" :busy="reading" @read="load()" />
</template>
<style scoped>
:host {
  display: block;
  width: 100%;
}
.wish-images {
  width: 100%;
  min-height: 200rpx;
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin: 20rpx 0;
}
.image-slot {
  width: calc((100% - 24rpx) / 3);
  height: 200rpx;
  border-radius: 18rpx;
  background: var(--theme-surface-soft, #f2f4f3);
  overflow: hidden;
}
.image-slot image {
  width: 100%;
  height: 100%;
}
.wish-images.compact .image-slot {
  width: 100%;
  height: 260rpx;
}
button.image-retry {
  font-size: 24rpx;
}
</style>

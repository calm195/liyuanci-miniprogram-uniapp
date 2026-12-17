<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import ImageViewer from '@/components/ImageViewer.vue'
import { contentSafetyMessage } from '@/utils/content-safety'
import { RequestError } from '@/utils/request'
import { uploadWishImage, downloadWishImage } from '@/api/wish-images'
import { uploadWhisperImage, requestWhisperImage } from '@/api/whisper-images'
import { readImageReviewStatus } from '@/api/content-image-status'
import { interactionKey } from '@/api/interactions'
import { session } from '@/utils/session'
import type { MediaUploadRecovery } from '@/utils/media-upload'
import {
  contentImageMaxBytes,
  contentImageMaxPixels,
  contentImageMessages,
  contentImageMinEdge,
  contentImageUploadMessage,
  imageUploadTooSmall,
  minImageUploadBytes,
} from '@/utils/image-upload'
const props = defineProps<{
  modelValue: string[]
  disabled?: boolean
  whisper?: boolean
  scanStates?: Record<string, string | undefined>
}>()
const emit = defineEmits<{
  'update:modelValue': [ids: string[]]
  busy: [value: boolean]
  picking: [value: boolean]
}>()
type ImageEntry = {
  key: string
  id?: string
  path: string
  scanState?: string
  progress?: number
  upload?: MediaUploadRecovery
  status: 'ready' | 'queued' | 'uploading' | 'processing' | 'rejected' | 'failed'
}
const entries = ref<ImageEntry[]>([])
const slides = computed(() =>
  entries.value.filter((item) => item.path).map((item) => ({ id: item.key, path: item.path })),
)
const previewIndex = ref<number | null>(null)
const uploadError = ref('')
const selectionError = ref('')
const error = computed(() => [uploadError.value, selectionError.value].filter(Boolean).join(' '))
const selecting = ref(false)
const uploadBusy = computed(
  () =>
    selecting.value ||
    entries.value.some(
      ({ status }) => status === 'queued' || status === 'uploading' || status === 'processing',
    ),
)
let draining = false
let generation = 0
let mounted = true
let visible = true
let reviewTimer: ReturnType<typeof globalThis.setTimeout> | undefined
let reviewFlight = false
let reviewDelay = 2500
function ticket() {
  const current = generation
  const epoch = session.getEpoch()
  return () => mounted && current === generation && epoch === session.getEpoch()
}
watch(
  () => session.getEpoch(),
  () => {
    closePreview()
    generation++
    entries.value = []
    selecting.value = false
    draining = false
    reviewFlight = false
    stopReviewTimer()
    uploadError.value = ''
    selectionError.value = ''
    emit('busy', false)
    emit('picking', false)
  },
  { flush: 'sync' },
)
watch(
  () => props.modelValue,
  async (ids) => {
    if (
      ids.join(',') ===
      entries.value
        .filter((item) => item.id)
        .map((item) => item.id)
        .join(',')
    )
      return
    closePreview()
    const current = ++generation
    const wasSelecting = selecting.value
    const wasBusy = wasSelecting || entries.value.some((item) => item.status !== 'ready')
    selecting.value = false
    draining = false
    reviewFlight = false
    stopReviewTimer()
    uploadError.value = ''
    selectionError.value = ''
    entries.value = ids.map((id) => ({ id, key: id, path: '', status: 'ready' }))
    if (wasSelecting) emit('picking', false)
    if (wasBusy) emit('busy', false)
    for (const item of entries.value) {
      if (scanState(item) === 'rejected') continue
      try {
        const path = props.whisper
          ? await requestWhisperImage(item.id!, undefined, 'thumbnail').promise
          : await downloadWishImage(item.id!)
        if (current === generation) item.path = path
      } catch {
        if (current === generation) uploadError.value = '部分图片暂不可预览，保存仍会保留原图。'
      }
    }
  },
  { immediate: true },
)
watch(
  () => props.disabled,
  (disabled) => {
    if (!disabled) void drainUploads()
  },
)
onShow(() => {
  visible = true
  scheduleReview(0)
})
onHide(() => {
  visible = false
  stopReviewTimer()
  closePreview()
})
onUnmounted(() => {
  generation++
  mounted = false
  stopReviewTimer()
})
function sync() {
  emit(
    'update:modelValue',
    entries.value.flatMap((item) => (item.id ? [item.id] : [])),
  )
  emit('busy', selecting.value || entries.value.some((item) => item.status !== 'ready'))
}
function scanState(item: ImageEntry) {
  const projected = item.id ? props.scanStates?.[item.id] : undefined
  if (projected === 'approved' || projected === 'rejected') return projected
  return item.scanState || projected
}

const waitingReview = computed(() =>
  entries.value.filter(
    (item) =>
      item.id && item.status === 'ready' && (!scanState(item) || scanState(item) === 'pending'),
  ),
)
watch(
  () => waitingReview.value.map((item) => item.id).join(','),
  () => {
    reviewDelay = 2500
    scheduleReview()
  },
  { immediate: true },
)
function stopReviewTimer() {
  if (reviewTimer !== undefined) globalThis.clearTimeout(reviewTimer)
  reviewTimer = undefined
}
function scheduleReview(delay = reviewDelay) {
  stopReviewTimer()
  if (mounted && visible && !reviewFlight && waitingReview.value.length > 0) {
    reviewTimer = globalThis.setTimeout(() => void refreshReviews(), delay)
  }
}
async function refreshReviews() {
  if (!mounted || !visible || reviewFlight) return
  const active = ticket()
  reviewFlight = true
  try {
    await Promise.all(
      waitingReview.value.map(async (item) => {
        try {
          const state = await readImageReviewStatus(item.id!, !!props.whisper)
          if (active() && visible && entries.value.includes(item)) item.scanState = state
        } catch (failure) {
          if (
            active() &&
            visible &&
            entries.value.includes(item) &&
            failure instanceof RequestError &&
            failure.error_code === 'NOT_FOUND'
          ) {
            item.scanState = 'rejected'
          }
        }
      }),
    )
  } finally {
    if (active()) {
      reviewFlight = false
      reviewDelay = Math.min(15000, reviewDelay * 2)
      scheduleReview()
    }
  }
}

async function upload(item: ImageEntry) {
  const active = ticket()
  item.progress = 0
  item.status = 'uploading'
  sync()
  try {
    const result = await (props.whisper ? uploadWhisperImage : uploadWishImage)(
      item.path,
      item.key,
      (percent) => {
        if (!active() || !entries.value.includes(item) || item.status !== 'uploading') return
        if (Number.isFinite(percent))
          item.progress = Math.max(item.progress ?? 0, Math.min(100, Math.trunc(percent)))
        if (item.progress === 100) item.status = 'processing'
      },
      { recovery: (item.upload ??= {}), active: () => active() && entries.value.includes(item) },
    )
    if (!active() || !entries.value.includes(item)) return
    item.id = result.id
    item.scanState =
      'scan_state' in result && typeof result.scan_state === 'string'
        ? result.scan_state
        : undefined
    item.status = 'ready'
    uni.$emit('app:notice', { message: '照片上传成功', kind: 'success' })
  } catch (failure) {
    if (active() && entries.value.includes(item)) {
      const safetyMessage = contentSafetyMessage(failure)
      item.status = safetyMessage ? 'rejected' : 'failed'
      uploadError.value =
        safetyMessage ||
        (failure instanceof RequestError
          ? contentImageUploadMessage(failure.error_code, failure.statusCode)
          : undefined) ||
        '图片上传尚未确认，请重试或移除后继续。'
    }
  } finally {
    if (active()) sync()
  }
}

// 相册只锁定当前选图操作。新照片追加到同一队列，由当前上传完成后继续处理。
async function drainUploads() {
  if (!mounted || draining) return
  const active = ticket()
  draining = true
  try {
    while (active() && !props.disabled) {
      const next = entries.value.find((item) => item.status === 'queued')
      if (!next) return
      await upload(next)
    }
  } finally {
    if (active()) draining = false
  }
}

async function retry(item: ImageEntry) {
  if (
    !mounted ||
    props.disabled ||
    uploadBusy.value ||
    !entries.value.includes(item) ||
    item.status !== 'failed'
  )
    return
  uploadError.value = ''
  item.status = 'queued'
  await drainUploads()
}

async function choose() {
  if (!mounted || selecting.value || props.disabled || entries.value.length >= 3) return
  const active = ticket()
  selecting.value = true
  selectionError.value = ''
  emit('busy', true)
  emit('picking', true)
  try {
    const result = await uni.chooseImage({
      count: 3 - entries.value.length,
      sizeType: [props.whisper ? 'original' : 'compressed'],
      sourceType: ['album', 'camera'],
    })
    // 选图器返回时可能已经离页或换号，旧文件不能上传到新会话。
    if (!active()) return
    emit('picking', false)
    const paths = Array.isArray(result.tempFilePaths) ? result.tempFilePaths : []
    const selected = paths.slice(0, 3 - entries.value.length)
    let invalid = ''
    let skippedSmallImage = false
    for (const [index, path] of selected.entries()) {
      if (!active()) return
      const file = Array.isArray(result.tempFiles) ? result.tempFiles[index] : undefined
      const size =
        file && typeof file !== 'string' && Number.isSafeInteger(file.size)
          ? file.size
          : (await uni.getFileInfo({ filePath: path }).catch(() => null))?.size
      if (!active()) return
      if (size === undefined || !Number.isSafeInteger(size)) {
        invalid = '无法确认图片大小，请重新选择。'
        continue
      }
      if (size < minImageUploadBytes) {
        skippedSmallImage = true
        continue
      }
      if (size > contentImageMaxBytes) {
        invalid = contentImageMessages.CONTENT_IMAGE_TOO_LARGE
        continue
      }
      if (props.whisper) {
        const info = await uni.getImageInfo({ src: path }).catch(() => null)
        if (!active()) return
        if (!info || (info.type && !['jpeg', 'jpg', 'png'].includes(info.type.toLowerCase()))) {
          invalid = contentImageMessages.CONTENT_IMAGE_INVALID_FORMAT
          continue
        }
        if (info.width < contentImageMinEdge || info.height < contentImageMinEdge) {
          invalid = contentImageMessages.CONTENT_IMAGE_DIMENSIONS_TOO_SMALL
          continue
        }
        if (info.width * info.height > contentImageMaxPixels) {
          invalid = contentImageMessages.CONTENT_IMAGE_PIXELS_EXCEEDED
          continue
        }
      }
      entries.value.push({ path, key: interactionKey(), status: 'queued' })
    }
    selectionError.value = [invalid, skippedSmallImage ? imageUploadTooSmall : '']
      .filter(Boolean)
      .join(' ')
  } catch (failure) {
    if (active() && !String((failure as { errMsg?: string })?.errMsg || '').includes('cancel'))
      selectionError.value = '未能选择图片，请重试。'
  } finally {
    if (active()) {
      selecting.value = false
      emit('picking', false)
      sync()
    }
  }
  if (active()) await drainUploads()
}
function remove(index: number) {
  if (props.disabled || uploadBusy.value) return
  entries.value.splice(index, 1)
  sync()
  uni.$emit('app:notice', { message: '照片已移除', kind: 'success' })
}
function move(index: number) {
  if (index === 0 || props.disabled || uploadBusy.value) return
  const entry = entries.value.splice(index, 1)[0]!
  entries.value.splice(index - 1, 0, entry)
  sync()
}
function preview(key: string) {
  const index = slides.value.findIndex((item) => item.id === key)
  if (index >= 0) previewIndex.value = index
}
function closePreview() {
  previewIndex.value = null
}
function previewFailed() {
  closePreview()
  uni.$emit('app:notice', { message: '图片暂不可预览，请重试', kind: 'error' })
}
</script>
<template>
  <view class="photo-editor"
    ><text class="section-title"
      >{{ whisper ? '悄悄话配图' : '心愿照片' }}（{{ entries.length }}/3）</text
    ><text class="photo-help">{{
      whisper
        ? '最多三张 JPG / PNG，单张不超过 4 MiB，图片与正文同版送审。'
        : '可选，最多三张 JPG / PNG。图片通过审核后随正文公开。'
    }}</text
    ><view class="photo-grid"
      ><view v-for="(item, index) in entries" :key="item.key" class="photo-item"
        ><image
          v-if="item.path"
          :src="item.path"
          mode="aspectFill"
          @click.stop="preview(item.key)"
        /><text v-else>原图已保留</text>
        <text v-if="item.status === 'queued'">等待上传</text>
        <text v-if="item.status === 'uploading'">上传中 {{ item.progress }}%</text>
        <text v-if="item.status === 'processing'">服务器处理中</text>
        <text v-if="scanState(item) === 'pending'">审核中</text>
        <text v-if="scanState(item) === 'rejected'">图片未通过审核，请移除或更换。</text>
        <button
          v-if="item.status === 'failed'"
          :disabled="disabled || uploadBusy"
          @click="retry(item)"
        >
          原请求重试</button
        ><view class="photo-actions"
          ><button :disabled="disabled || uploadBusy || index === 0" @click="move(index)">
            前移</button
          ><button :disabled="disabled || uploadBusy" @click="remove(index)">移除</button></view
        ></view
      ></view
    ><button v-if="entries.length < 3" :disabled="disabled || selecting" @click="choose">
      ＋ 添加照片</button
    ><AppNotice :message="error" kind="warning"
  /></view>
  <ImageViewer
    v-if="previewIndex !== null"
    :slides="slides"
    :current="previewIndex"
    tap-to-close
    @close="closePreview"
    @change="previewIndex = $event"
    @image-error="previewFailed"
  />
</template>
<style scoped>
.photo-editor {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}
.photo-help {
  font-size: 24rpx;
  color: var(--theme-muted);
  line-height: 1.6;
}
.photo-grid {
  display: flex;
  gap: 12rpx;
}
.photo-item {
  width: calc((100% - 24rpx) / 3);
}
.photo-item image {
  width: 100%;
  height: 170rpx;
  border-radius: 16rpx;
}
.photo-actions {
  display: flex;
  gap: 6rpx;
}
.photo-item button {
  font-size: 22rpx;
  padding: 2rpx 8rpx;
  min-height: 50rpx;
}
</style>

<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, onUnmounted, ref, watch } from 'vue'
import ImageViewer from '@/components/ImageViewer.vue'
import type { GuideImage } from '@/api/guides'
import { guideProjection, guideTail, type GuideBlock } from '@/utils/guide-markdown'
import {
  downloadGuideImage,
  guideImageUrl,
  GuideImageError,
  type GuideImageScope,
  type GuideImageVariant,
} from '@/utils/guide-images'
import { session } from '@/utils/session'

const props = defineProps<{
  blocks: GuideBlock[]
  imageIds: string[]
  images: GuideImage[]
  scope: GuideImageScope
  version: string | number
  detached?: boolean
  identify?: boolean
  localPaths?: Record<string, string>
  missing?: string[]
}>()
const emit = defineEmits<{ invalidated: [id: string, status: number] }>()
type ImageState = { blocked?: boolean; path: string; state: 'loading' | 'ready' | 'failed' }
const thumbnails = ref<Record<string, ImageState>>({})
const previews = ref<Record<string, ImageState>>({})
const original = ref('')
const openingOriginal = ref(false)
const gallery = ref<number>()
const owner = session.getEpoch()
const valid = computed(
  () =>
    session.getEpoch() === owner &&
    guideProjection(props.blocks, props.imageIds) &&
    Array.isArray(props.images),
)
const media = computed(() => new Map(props.images?.map((image) => [image.id, image]) ?? []))
const tail = computed(() => (valid.value ? guideTail(props.blocks, props.imageIds) : []))
const slides = computed(() =>
  valid.value
    ? props.imageIds.map((id) => ({
        id,
        path: previews.value[id]?.path || '',
        state: previews.value[id]?.state,
      }))
    : [],
)
const currentId = computed(() =>
  gallery.value === undefined ? '' : props.imageIds[gallery.value] || '',
)
let generation = 0
let previewGeneration = 0
let originalGeneration = 0

function resetOriginal() {
  originalGeneration++
  original.value = ''
  openingOriginal.value = false
}

function close() {
  previewGeneration++
  gallery.value = undefined
  previews.value = {}
  resetOriginal()
}
async function picture(id: string, variant: GuideImageVariant, force = false) {
  if (!valid.value || !props.imageIds.includes(id)) return
  const isOriginal = variant === 'original'
  if (isOriginal && (id !== currentId.value || openingOriginal.value)) return
  const records = variant === 'thumbnail' ? thumbnails : previews
  if (variant !== 'original' && records.value[id] && (!force || records.value[id]?.blocked)) return
  const run = generation
  const preview = previewGeneration
  const originalRun = isOriginal ? ++originalGeneration : originalGeneration
  const active = () =>
    valid.value &&
    run === generation &&
    (variant === 'thumbnail' || preview === previewGeneration) &&
    (!isOriginal || (originalRun === originalGeneration && currentId.value === id))
  if (variant === 'original') openingOriginal.value = true
  else records.value[id] = { path: '', state: 'loading' }
  try {
    if (props.missing?.includes(id)) throw new GuideImageError()
    const local = variant === 'thumbnail' && props.localPaths?.[id]
    const path =
      local || (await downloadGuideImage(media.value.get(id), variant, props.scope, props.imageIds))
    if (!active()) return
    if (variant === 'original') original.value = path
    else records.value[id] = { path, state: 'ready' }
  } catch (failure) {
    if (!active()) return
    const denied =
      failure instanceof GuideImageError &&
      failure.statusCode &&
      [401, 403, 404, 410].includes(failure.statusCode)
        ? failure.statusCode
        : 0
    if (variant !== 'original') records.value[id] = { path: '', state: 'failed', blocked: !!denied }
    if (denied) emit('invalidated', id, denied)
    else if (variant === 'original')
      uni.$emit('app:notice', { message: '原图暂不可查看。', kind: 'error' })
  } finally {
    if (active() && variant === 'original') openingOriginal.value = false
  }
}

watch(
  () =>
    [
      props.blocks,
      props.imageIds,
      props.images,
      props.version,
      props.scope.kind,
      props.scope.kind === 'public' ? props.scope.guideId : undefined,
      props.missing,
      session.getEpoch(),
    ] as const,
  () => {
    generation++
    close()
    thumbnails.value = {}
    if (valid.value) for (const id of props.imageIds) void picture(id, 'thumbnail')
  },
  { immediate: true, flush: 'sync' },
)
onUnmounted(() => generation++)

function open(index: number, force = false) {
  const id = props.imageIds[index]
  if (props.detached || !id) return
  if (gallery.value !== index) resetOriginal()
  gallery.value = index
  void picture(id, 'preview', force)
}
function imageLabel(id: string) {
  const position = props.imageIds.indexOf(id)
  return position === 0 ? '配图 1 · 封面' : '配图 ' + (position + 1)
}
function detectionHint(id: string) {
  const status = media.value.get(id)?.status
  if (status === 'scanning') return '配图检测中'
  if (status === 'failed') return '配图检测失败，可回到配图区重试'
  if (status === 'rejected') return '配图未通过检查，请替换或移除'
  return ''
}
const pendingThumbnails = computed(() =>
  props.imageIds.filter(
    (id) =>
      thumbnails.value[id]?.state === 'failed' &&
      !thumbnails.value[id]?.blocked &&
      !props.missing?.includes(id) &&
      guideImageUrl(media.value.get(id), 'thumbnail', props.scope, props.imageIds),
  ),
)
const loadingThumbnails = computed(() =>
  Object.values(thumbnails.value).some((item) => item.state === 'loading'),
)
function recoverThumbnails() {
  for (const id of pendingThumbnails.value) void picture(id, 'thumbnail', true)
}
function imageHint(id: string) {
  const detection = detectionHint(id)
  if (detection) return detection
  if (thumbnails.value[id]?.state === 'loading') return '正在读取图片…'
  return '配图暂不可查看'
}
</script>

<template>
  <view v-if="valid" class="guide-document">
    <AutomaticRead
      :enabled="!!pendingThumbnails.length"
      :busy="loadingThumbnails"
      @read="recoverThumbnails()"
    />
    <view v-for="(block, index) in blocks" :key="index">
      <view v-if="block.type === 'blank'" class="guide-blank" aria-hidden="true" />
      <view v-else-if="block.type === 'image'" class="guide-figure">
        <image
          v-if="thumbnails[block.image_id]?.path"
          class="guide-figure-image"
          :src="thumbnails[block.image_id]?.path"
          mode="widthFix"
          :aria-label="imageLabel(block.image_id)"
          @click="open(imageIds.indexOf(block.image_id))"
          @error="thumbnails[block.image_id] = { path: '', state: 'failed' }"
        />
        <view v-else class="guide-image-state">
          <text>{{ imageHint(block.image_id) }}</text>
        </view>
        <text
          v-if="identify && thumbnails[block.image_id]?.path && detectionHint(block.image_id)"
          class="guide-image-label"
          >{{ detectionHint(block.image_id) }}</text
        >
        <text v-if="identify" class="guide-image-label">{{ imageLabel(block.image_id) }}</text>
        <text v-if="block.caption" class="guide-caption">{{ block.caption }}</text>
      </view>
      <view
        v-else
        class="guide-line"
        :class="[
          'guide-' + block.type,
          block.type === 'heading' ? 'guide-level-' + block.level : '',
        ]"
      >
        <text v-if="block.type === 'list_item'" class="guide-list-mark">{{
          block.ordered ? block.number + '.' : '•'
        }}</text>
        <text class="guide-line-text" user-select>
          <text
            v-for="(span, spanIndex) in block.spans"
            :key="spanIndex"
            :class="{ 'guide-bold': span.bold }"
            >{{ span.text }}</text
          >
        </text>
      </view>
    </view>
    <view v-if="tail.length" class="guide-tail">
      <text class="guide-tail-title">配图</text>
      <view v-for="id in tail" :key="id" class="guide-figure">
        <image
          v-if="thumbnails[id]?.path"
          class="guide-figure-image"
          :src="thumbnails[id]?.path"
          mode="widthFix"
          :aria-label="imageLabel(id)"
          @click="open(imageIds.indexOf(id))"
          @error="thumbnails[id] = { path: '', state: 'failed' }"
        />
        <view v-else class="guide-image-state">
          <text>{{ imageHint(id) }}</text>
        </view>
        <text
          v-if="identify && thumbnails[id]?.path && detectionHint(id)"
          class="guide-image-label"
          >{{ detectionHint(id) }}</text
        >
        <text v-if="identify" class="guide-image-label">{{ imageLabel(id) }}</text>
      </view>
    </view>
    <ImageViewer
      v-if="gallery !== undefined"
      :slides="slides"
      :current="gallery"
      :original-path="original"
      :opening-original="openingOriginal"
      :can-view-original="!!guideImageUrl(media.get(currentId), 'original', scope, imageIds)"
      @change="open"
      @close="close"
      @retry="open($event, true)"
      @image-error="previews[imageIds[$event]!] = { path: '', state: 'failed' }"
      @view-original="picture(currentId, 'original')"
      @return-from-original="resetOriginal"
      @original-error="resetOriginal"
    />
  </view>
  <text v-else class="ui-state">暂时无法展示攻略正文。</text>
</template>

<style scoped>
:host {
  display: block;
  width: 100%;
  min-width: 0;
}

.guide-document {
  width: 100%;
  min-width: 0;
  color: var(--theme-ink);
  font-size: 30rpx;
  line-height: 1.8;
}
.guide-line {
  margin: 0 0 20rpx;
}
.guide-line-text,
.guide-caption {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.guide-line-text {
  display: block;
  min-width: 0;
}
.guide-blank {
  height: 18rpx;
}
.guide-bold,
.guide-heading,
.guide-tail-title {
  font-weight: 700;
}
.guide-level-2 {
  font-size: 36rpx;
}
.guide-level-3 {
  font-size: 32rpx;
}
.guide-quote {
  padding: 12rpx 18rpx;
  border-left: 6rpx solid var(--theme-teal);
  background: var(--theme-mint);
}
.guide-list_item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 12rpx;
}
.guide-list-mark {
  color: var(--theme-teal);
}
.guide-figure {
  display: grid;
  gap: 6rpx;
  margin: 20rpx 0;
  text-align: center;
}
.guide-figure-image {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 16rpx;
  background: var(--theme-mint);
}
.guide-image-state {
  display: grid;
  justify-items: center;
  gap: 10rpx;
  padding: 18rpx;
  color: var(--theme-muted);
  background: var(--theme-mint);
  border-radius: 16rpx;
}
.guide-image-label,
.guide-caption {
  color: var(--theme-muted);
  font-size: 24rpx;
}
.guide-tail {
  margin-top: 24rpx;
  padding-top: 12rpx;
  border-top: 1rpx solid var(--theme-line);
}
</style>

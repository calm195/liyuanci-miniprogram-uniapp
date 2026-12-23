<script setup lang="ts">
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSheet from '@/components/AppSheet.vue'
import { useThemeStore } from '@/stores/theme'
import { ShareSourceChanged } from '@/utils/share'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { openSharePosterMenu, savePosterToAlbum } from '@/utils/share-poster'
import {
  paintShareCover,
  paintSharePoster,
  removeShareImage,
  type SharePaintItem,
} from '@/utils/share-paint'

const props = withDefaults(
  defineProps<{
    open: boolean
    item: SharePaintItem
    enabled: boolean
    getCode: () => Promise<string>
    validate: () => Promise<void>
    path: string
    timeline?: boolean
  }>(),
  { timeline: true },
)
const emit = defineEmits<{ close: []; invalid: []; cover: [path: string] }>()
const theme = useThemeStore()
const instance = getCurrentInstance()
// setup 早于全局页面 mixin 的初始化，挂载后再订阅所属页面的显示与隐藏。
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})
const visible = computed(() => mounted.value && !!instance?.proxy?.isPageVisible)
const friendTitle = computed(() => {
  const item = props.item
  if (item.friendTitle) return item.friendTitle
  if (item.kind === 'brand' && item.slogan) return '鲤愿池 · ' + item.slogan
  if (item.kind === 'box') return item.invite + ' · ' + item.title
  return item.title
})
const cover = ref('')
const poster = ref('')
const mode = ref<'options' | 'preparing' | 'failed' | 'preview'>('options')
const failed = ref('')
const denied = ref(false)
const delivering = ref(false)
const notice = ref('')
const error = ref('')
let generation = 0
let coverGeneration = 0
const inUse = new Set<string>()

function resetPoster() {
  generation++
  if (!inUse.has(poster.value)) removeShareImage(poster.value)
  poster.value = ''
  mode.value = 'options'
  delivering.value = false
  denied.value = false
  failed.value = ''
  notice.value = ''
  error.value = ''
}
function clearImages() {
  coverGeneration++
  resetPoster()
  if (cover.value) {
    emit('cover', '')
    removeShareImage(cover.value, true)
    cover.value = ''
  }
}

// 原生分享钩子是同步读取。页面显示时预绘封面，海报只在用户选择后取码。
watch(
  [visible, () => props.item, () => session.getEpoch()],
  async ([shown, item, epoch], previous) => {
    clearImages()
    if (!shown || (previous?.length && previous[2] !== epoch)) {
      if (props.open && previous?.[0]) emit('close')
      if (!shown) return
    }
    const current = coverGeneration
    try {
      const path = await paintShareCover(item)
      if (current !== coverGeneration || !visible.value) return removeShareImage(path)
      cover.value = path
      emit('cover', path)
    } catch {
      // 封面不可用时保留页面提供的安全兜底卡片。
    }
  },
  { immediate: true, flush: 'sync' },
)
watch([() => props.open, () => props.enabled], resetPoster, { flush: 'sync' })
onBeforeUnmount(clearImages)

function fail(message: string) {
  resetPoster()
  failed.value = message
  mode.value = 'failed'
  error.value = message
}

function handleFailure(failure: unknown, fallback: string) {
  const message = failure instanceof Error ? failure.message : fallback
  if (
    props.item.kind !== 'brand' &&
    (failure instanceof ShareSourceChanged ||
      (failure instanceof RequestError && [403, 404, 409, 410].includes(failure.statusCode)))
  ) {
    resetPoster()
    emit('close')
    emit('invalid')
    // 公开读取被拒绝后，详情页会呈现不可见状态，避免再用通用报错遮挡导航。
    if (failure instanceof ShareSourceChanged) uni.$emit('app:notice', { kind: 'error', message })
    return
  }
  fail(message)
}

async function generate() {
  if (!visible.value || !props.open || !props.enabled || mode.value === 'preparing') return
  resetPoster()
  const current = generation
  const item = props.item
  mode.value = 'preparing'
  try {
    const code = await props.getCode()
    if (current !== generation) return
    const result = await paintSharePoster(item, code)
    if (current !== generation) return removeShareImage(result)
    poster.value = result
    mode.value = 'preview'
  } catch (failure) {
    if (current === generation) handleFailure(failure, '小程序码暂时不可用')
  }
}

async function deliver(action: 'save' | 'forward') {
  if (!visible.value || !props.open || !props.enabled || !poster.value || delivering.value) return
  const current = generation
  const active = () => current === generation && visible.value
  denied.value = false
  notice.value = ''
  error.value = ''
  delivering.value = true
  // 防止在预览期间已撤回、换版、禁用或换号的内容再次进入微信。
  try {
    await props.validate()
  } catch (failure) {
    if (active()) handleFailure(failure, '内容已变化，请重新生成。')
    return
  }
  if (!active()) return
  // 微信菜单可能先令页面隐藏。立即撤下预览，等微信读取结束再释放正在传递的临时文件。
  const image = poster.value
  inUse.add(image)
  try {
    const result =
      action === 'save'
        ? await savePosterToAlbum(image, active)
        : await openSharePosterMenu(image, props.path, active, false)
    if (!active()) return
    if (result === 'saved') notice.value = '海报已保存到相册。'
    if (result === 'denied') denied.value = true
  } catch (failure) {
    if (active()) error.value = failure instanceof Error ? failure.message : '操作未完成，请重试。'
  } finally {
    inUse.delete(image)
    if (poster.value !== image) removeShareImage(image)
    if (active()) delivering.value = false
  }
}
</script>

<template>
  <root-portal v-if="open && visible">
    <view class="share-panel" :class="{ dark: theme.mode === 'dark' }" :style="theme.variables">
      <AppSheet
        v-if="mode === 'options'"
        :title="item.kind === 'brand' ? '分享鲤愿池' : '分享' + item.name"
        @close="emit('close')"
      >
        <view class="share-summary">
          <image :src="cover || '/static/share-cover.png'" class="mini-cover" mode="aspectFill" />
          <view class="card-text">
            <view class="feature-title clamp">{{ friendTitle }}</view>
            <view class="muted">{{ item.time || '微信好友卡片' }}</view>
          </view>
        </view>
        <button class="option" open-type="share">
          <view class="medallion color1"><AppIcon name="send" :size="40" /></view>
          <view class="option-text">
            <view>转发给好友</view><view class="muted">发送可直接打开的小程序卡片</view>
          </view>
          <AppIcon name="chevron" :size="32" />
        </button>
        <button v-if="enabled" class="option" @click="generate">
          <view class="medallion color0"><AppIcon name="gift" :size="40" /></view>
          <view class="option-text">
            <view>生成分享海报</view>
            <view class="muted">带小程序码的图片，可直接转发或保存</view>
          </view>
          <AppIcon name="chevron" :size="32" />
        </button>
        <view v-if="timeline && item.kind !== 'whisper'" class="footnote"
          >分享到朋友圈，请使用微信右上角菜单。</view
        >
      </AppSheet>
      <view v-else class="poster-view" role="dialog" aria-modal="true" aria-label="分享海报">
        <view class="preview-head">
          <button aria-label="关闭海报" @click="resetPoster">×</button>分享海报
        </view>
        <view v-if="mode === 'failed'" class="broken">
          <view class="section-name">{{ failed }}</view>
          <view>海报还未生成，可以重试或改发好友卡片。</view>
          <button class="primary" @click="generate">重新生成</button>
          <button class="secondary" @click="resetPoster">返回分享选项</button>
        </view>
        <view v-else-if="mode === 'preparing'" class="broken">
          <view class="section-name">正在生成海报…</view>
          <view>正在核对公开内容和小程序码。</view>
          <button class="secondary" @click="resetPoster">取消</button>
        </view>
        <template v-else>
          <image
            class="large"
            mode="aspectFit"
            :src="poster"
            @error="fail('海报读取失败，请重试。')"
          />
          <view class="caution">图片可能被保留，转发前请核对内容。</view>
          <view class="pair">
            <button
              class="secondary"
              :disabled="delivering"
              :loading="isPageActionPending('poster-save')"
              @click="runPageAction(() => deliver('save'), 'poster-save')"
            >
              保存图片
            </button>
            <button
              class="primary"
              :disabled="delivering"
              :loading="isPageActionPending('poster-forward')"
              @click="runPageAction(() => deliver('forward'), 'poster-forward')"
            >
              转发图片
            </button>
          </view>
        </template>
      </view>
      <AppSheet v-if="denied" title="未获得相册权限" @close="denied = false">
        <view class="modal-copy">图片未保存。可在设置中开启相册权限，也可以直接转发图片。</view>
        <button
          class="primary"
          :loading="isPageActionPending('poster-direct')"
          @click="runPageAction(() => deliver('forward'), 'poster-direct')"
        >
          直接转发图片
        </button>
        <button class="cancel" @click="denied = false">取消</button>
      </AppSheet>
      <AppNotice :message="notice" kind="success" />
      <AppNotice :message="error" kind="error" floating-only />
    </view>
  </root-portal>
</template>

<style scoped>
.share-panel {
  --sheet-shade: #17232068;
  color: var(--theme-ink);
  font-size: 28rpx;
  line-height: 1.5;
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9rpx;
  color: inherit;
  margin: 0;
  font: inherit;
  background: none;
  border: none;
  border-radius: 0;
  padding: 0;
  line-height: 1.4;
  min-height: 44px;
}
button::after {
  border: 0;
}
.option,
.share-summary {
  display: flex;
  align-items: center;
  gap: 22rpx;
  min-height: 124rpx;
  padding: 21rpx 0;
  width: 100%;
  text-align: left;
}
.option + .option {
  border-top: 1px solid var(--theme-line);
}
.medallion {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: none;
  width: 77rpx;
  height: 77rpx;
  border-radius: 50%;
}
.color0 {
  background: #fff1e3;
}
.color1 {
  background: #dff3eb;
}
.option-text,
.card-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.feature-title,
.option-text {
  font-size: 30rpx;
  font-weight: 650;
}
.muted,
.footnote {
  color: var(--theme-muted);
  font-weight: 400;
  font-size: 24rpx;
  line-height: 1.55;
}
.muted {
  margin-top: 3rpx;
}
.share-summary {
  background: var(--theme-canvas);
  padding: 18rpx;
  border-radius: 24rpx;
  margin: 28rpx 0 6rpx;
  min-height: 0;
}
.mini-cover {
  width: 160rpx;
  height: 128rpx;
  border-radius: 15rpx;
  flex: none;
}
.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.footnote {
  padding: 15rpx 0;
  text-align: center;
}
.poster-view {
  background: #16211f;
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  color: #fff;
  z-index: 1500;
  padding: 0 30rpx calc(36rpx + env(safe-area-inset-bottom));
}
.preview-head {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  height: 48px;
  font-size: 16px;
  font-weight: 650;
  width: 100%;
  flex: none;
}
.preview-head button {
  position: absolute;
  left: 6px;
  width: 44px;
  font-size: 28px;
  font-weight: 400;
}
.large {
  flex: 1;
  min-height: 0;
  width: 100%;
  margin-top: 18rpx;
}
.caution {
  margin-top: 24rpx;
  color: #e5e9e7;
  font-size: 24rpx;
}
.pair {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 28rpx;
  width: 100%;
  flex: none;
}
.primary,
.secondary {
  min-height: max(44px, 88rpx);
  padding: 10rpx 30rpx;
  font-weight: 650;
  border-radius: 24rpx;
  color: white;
  font-size: 29rpx;
}
.primary {
  flex: 1;
  background: #bd4c34;
}
.dark .primary {
  background: #b44832;
}
.secondary {
  border: 1px solid #ffffff4d;
  flex: 0.65;
}
.broken {
  padding: 100rpx 40rpx;
  text-align: center;
  font-size: 26rpx;
  overflow-wrap: anywhere;
}
.section-name {
  font-size: 36rpx;
  font-weight: 700;
  margin: 30rpx auto 12rpx;
}
.broken button {
  width: 100%;
  margin-top: 24rpx;
}
.modal-copy {
  margin: 32rpx 0;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.modal-copy + .primary {
  width: 100%;
}
.cancel {
  width: 100%;
  color: var(--theme-muted);
}
</style>

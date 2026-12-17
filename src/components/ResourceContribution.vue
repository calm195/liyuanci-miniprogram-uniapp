<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { getResourceSubmissionQr } from '@/api/resource-submission-qr'
const props = defineProps<{ open: boolean; embedded?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const imageUrl = ref('')
const state = ref<'loading' | 'empty' | 'ready' | 'failed'>('loading')
let generation = 0
async function load(failedUrl?: string) {
  if (!props.open) return
  const current = ++generation
  imageUrl.value = ''
  state.value = 'loading'
  try {
    const next = await getResourceSubmissionQr()
    if (!props.open || current !== generation) return
    imageUrl.value = next || ''
    state.value = !next ? 'empty' : next === failedUrl ? 'failed' : 'ready'
  } catch {
    if (props.open && current === generation) state.value = 'failed'
  }
}
// 图片取回时运营可能已替换版本。重读配置，只有图片确实已更新才自动重新加载。
function imageFailed(url?: string) {
  if (url && url === imageUrl.value && state.value === 'ready') void load(url)
}
function onImageError(event: { currentTarget: unknown }) {
  const target = event.currentTarget as { dataset?: { url?: string } } | null
  imageFailed(target?.dataset?.url)
}
function preview() {
  if (!props.open || state.value !== 'ready' || !imageUrl.value) return
  const url = imageUrl.value
  const current = generation
  uni.previewImage({
    urls: [url],
    current: url,
    fail: () => {
      if (current === generation) imageFailed(url)
    },
  })
}
watch(
  () => props.open,
  (open) => {
    if (open) void load()
    else {
      generation++
      imageUrl.value = ''
    }
  },
  { immediate: true, flush: 'sync' },
)
onUnmounted(() => {
  generation++
})
</script>
<template>
  <view
    v-if="open"
    :class="embedded ? 'contribution-inline' : 'contribution-mask'"
    @tap.self="!embedded && emit('close')"
  >
    <view class="contribution-panel">
      <text class="ui-copy title">资料投稿</text>
      <text v-if="state === 'loading'" class="ui-copy">正在读取投稿二维码…</text>
      <text v-else-if="state === 'empty'" class="ui-copy">投稿二维码暂未配置</text>
      <template v-else-if="state === 'failed'">
        <AppNotice message="二维码加载失败，请重试。" kind="error" />
        <button
          class="ui-button"
          :loading="isPageActionPending('components-ResourceContribution-button-1')"
          @click="runPageAction(() => load(), 'components-ResourceContribution-button-1')"
        >
          重试加载
        </button>
      </template>
      <template v-else>
        <text class="ui-copy">添加资料负责人微信，备注“资料投稿”</text>
        <image
          :key="imageUrl"
          :src="imageUrl"
          :data-url="imageUrl"
          class="contribution-image"
          mode="widthFix"
          @click="preview"
          @error="onImageError"
        />
        <button
          class="ui-button"
          :loading="isPageActionPending('components-ResourceContribution-button-2')"
          @click="runPageAction(() => preview(), 'components-ResourceContribution-button-2')"
        >
          查看大图
        </button>
      </template>
      <button v-if="!embedded" class="ui-button" @click="emit('close')">关闭</button>
    </view>
  </view>
</template>
<style scoped>
.contribution-inline .contribution-panel {
  border-radius: 30rpx;
  box-shadow: none;
  max-height: none;
  padding-bottom: 30rpx;
}

.contribution-mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgb(20 37 31 / 35%);
}
.contribution-panel {
  width: 100%;
  max-height: 85vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 20px 18px calc(20px + env(safe-area-inset-bottom));
  border-radius: 18px 18px 0 0;
  background: var(--theme-surface);
  color: var(--learn-ink, var(--theme-ink));
  box-shadow: 0 -10px 32px #10223b14;
}
.contribution-panel .title {
  font-size: 18px;
  font-weight: 700;
  margin: 0 0 3px;
}
.contribution-panel .ui-copy:not(.title) {
  font-size: 14px;
  line-height: 1.65;
  color: var(--learn-sub, var(--theme-muted));
}
.contribution-panel button {
  width: 100%;
  margin: 8px 0 0;
}
.contribution-image {
  width: 100%;
  height: auto;
  max-width: 320px;
  align-self: center;
  background: white;
}
</style>

<script setup lang="ts">
import { ref } from 'vue'
import { resourceContributionImage } from '@/config/resources'
defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const failed = ref(false)
const attempt = ref(0)
function preview() {
  if (!resourceContributionImage || failed.value) return
  uni.previewImage({
    urls: [resourceContributionImage],
    current: resourceContributionImage,
    fail: () => {
      failed.value = true
    },
  })
}
function retry() {
  failed.value = false
  attempt.value++
}
</script>
<template>
  <view v-if="open" class="contribution-mask" @tap.self="emit('close')">
    <view class="contribution-panel">
      <text class="ui-copy title">资料投稿</text>
      <text class="ui-copy">添加资料负责人微信，备注“资料投稿”</text>
      <text v-if="!resourceContributionImage" class="ui-copy">投稿二维码暂未配置</text>
      <template v-else>
        <AppNotice :message="failed ? '二维码加载失败，请重试。' : ''" kind="error" />
        <image
          v-if="!failed"
          :key="attempt"
          :src="resourceContributionImage"
          class="contribution-image"
          mode="widthFix"
          @error="failed = true"
        />
        <button
          v-if="failed"
          class="ui-button"
          :loading="isPageActionPending('components-ResourceContribution-button-1')"
          @click="runPageAction(() => retry(), 'components-ResourceContribution-button-1')"
        >
          重试加载
        </button>
        <button
          v-else
          class="ui-button"
          :loading="isPageActionPending('components-ResourceContribution-button-2')"
          @click="runPageAction(() => preview(), 'components-ResourceContribution-button-2')"
        >
          查看大图
        </button>
      </template>
      <button class="ui-button" @click="emit('close')">关闭</button>
    </view>
  </view>
</template>
<style scoped>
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

<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { onMounted, onUnmounted, ref } from 'vue'
import { callWhisper } from '@/api/whispers'
import type { HelpDirectory } from '@/types/whispers'

const directory = ref<HelpDirectory | null>(null)
const busy = ref(false)
const message = ref('')
let generation = 0
async function load() {
  const run = ++generation
  let state = ''
  message.value = ''
  busy.value = true
  directory.value = null
  try {
    const result = await callWhisper(
      'whisperHelpGet',
      {},
      { anonymous: true, onDirectoryState: (s) => (state = s) },
    )
    if (run !== generation) return
    if (result.status === 'ready' && result.items.length) directory.value = result
    else if (result.status === 'ready' || state === 'empty')
      message.value = '当前目录暂无可展示的援助渠道。'
    else if (state === 'unconfigured') message.value = '公共援助目录尚未配置。'
    else message.value = '暂时无法读取公共援助目录，请稍后重试。'
  } catch {
    if (run === generation) message.value = '暂时无法读取公共援助目录，请稍后重试。'
  } finally {
    if (run === generation) busy.value = false
  }
}
onMounted(() => void load())
onUnmounted(() => {
  generation++
})
</script>
<template>
  <view class="ui-section ui-stack">
    <view class="directory-heading">
      <text class="ui-text-reset font-bold">公共援助</text>
      <AutomaticRead scope="HelpDirectoryPanel" :enabled="!!message" :busy="!!busy" @read="load" />
    </view>
    <text v-if="busy" class="ui-copy">正在读取援助目录…</text>
    <text v-else-if="message" class="ui-copy">{{ message }}</text>
    <template v-else-if="directory">
      <text class="directory-meta">核验日期（UTC） · {{ directory.verified_at }}</text>
      <view v-for="(item, index) in directory.items" :key="index" class="directory-item">
        <text class="ui-copy">{{ item.label }}</text>
        <text class="directory-contact" selectable>{{ item.contact }}</text>
        <text class="directory-meta" selectable>来源 · {{ item.source_url }}</text>
      </view>
    </template>
  </view>
</template>
<style scoped>
.directory-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10rpx;
}
.directory-item {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  overflow-wrap: anywhere;
}
.directory-meta {
  color: var(--theme-muted);
  font-size: 24rpx;
}
.directory-contact {
  color: var(--theme-teal);
  font-weight: 600;
}
</style>

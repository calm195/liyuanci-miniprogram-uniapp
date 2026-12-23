<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import { openBoxPlaza } from '@/utils/navigation'
const error = ref('')
async function load() {
  error.value = ''
  try {
    await openBoxPlaza()
  } catch {
    error.value = '心愿广场暂时无法打开。'
  }
}
onLoad(load)
onPullDownRefresh(async () => {
  try {
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage title="全部任务盒"
    ><text class="ui-state">{{ error || '正在前往心愿广场…' }}</text>
    <button v-if="error" class="ui-button" @click="load">重试</button>
  </AppPage>
</template>

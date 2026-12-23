<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import { useBoxScope } from '@/composables/use-box-scope'
import { readBoxEvent, boxFailure } from '@/api/task-box'
import { openBoxPlaza } from '@/utils/navigation'

const id = ref('')
const error = ref('')
let run = 0
onLoad((q) => {
  id.value = q?.id || ''
})
const scope = useBoxScope(load, () => {
  run++
})
// 旧链接只允许进入原期次。不存在或暂停的期次不能悄悄改指当前活动。
async function load() {
  const target = id.value
  const active = scope.active()
  const ticket = ++run
  const current = () => active() && ticket === run && target === id.value
  error.value = ''
  try {
    const event = target ? await readBoxEvent(target) : undefined
    if (!current()) return
    if (!event || event.id !== target) {
      error.value = '原活动暂不可用。'
      return
    }
    await openBoxPlaza(target)
  } catch (e) {
    if (current()) error.value = boxFailure(e)
  }
}
onPullDownRefresh(async () => {
  try {
    await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage title="任务盒"
    ><text class="ui-state">{{ error || '正在核对原活动…' }}</text>
    <button v-if="error" class="ui-button" @click="load">重新核对</button>
  </AppPage>
</template>

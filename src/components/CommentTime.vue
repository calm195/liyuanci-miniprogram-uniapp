<script lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { onShow, onHide } from '@dcloudio/uni-app'
import { commentTime } from '@/utils/time'
const now = ref(Date.now())
let active = 0
let timer: ReturnType<typeof globalThis.setInterval> | undefined
</script>
<script setup lang="ts">
defineProps<{ time?: string | null }>()
let running = false
function start() {
  now.value = Date.now()
  if (running) return
  running = true
  if (++active === 1)
    timer = globalThis.setInterval(() => {
      now.value = Date.now()
    }, 10000)
}
function stop() {
  if (!running) return
  running = false
  if (--active === 0) globalThis.clearInterval(timer)
}
onMounted(start)
onShow(start)
onHide(stop)
onUnmounted(stop)
</script>
<template>
  <text v-if="time" class="stamp">{{ commentTime(time, now) }}</text>
</template>
<style scoped>
.stamp {
  margin: 0;
  display: block;
  color: var(--theme-muted);
  font-size: 24rpx;
  font-weight: 400;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
</style>

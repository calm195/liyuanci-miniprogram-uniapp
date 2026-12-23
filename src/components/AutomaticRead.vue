<script setup lang="ts">
import { pageReadBudget } from '@/utils/read-budget'
import { onMounted, onUnmounted, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
const props = defineProps<{ enabled: boolean; busy?: boolean; interval?: number; scope?: string }>()
const emit = defineEmits<{ read: [] }>()
const delays = [2000, 5000, 15000, 30000]
let timer: ReturnType<typeof globalThis.setTimeout> | undefined
let mounted = false
let connected = true
let visible = true
let budget = new Map<string, number>()
const key = () => props.scope || 'read'
function cancel() {
  globalThis.clearTimeout(timer)
  timer = undefined
}
function schedule(immediate = false) {
  cancel()
  if (!connected || !mounted || !visible || !props.enabled || props.busy) return
  const attempt = budget.get(key()) ?? 0
  const delay = immediate ? 250 : props.interval || delays[attempt]
  if (!delay) return
  timer = globalThis.setTimeout(() => {
    if (!connected || !mounted || !visible || !props.enabled || props.busy) return
    if (!props.interval) budget.set(key(), attempt + 1)
    emit('read')
    schedule()
  }, delay)
}
function resume() {
  if (!mounted || !visible) return
  budget.delete(key())
  schedule(true)
}
function network(state: { isConnected: boolean }) {
  // 同一网络状态可能重复通知，只有离线转在线才重置退避次数。
  if (connected === state.isConnected) return
  connected = state.isConnected
  if (connected) resume()
  else cancel()
}
onMounted(() => {
  if (props.scope) budget = pageReadBudget()
  mounted = true
  uni.onNetworkStatusChange?.(network)
  schedule()
})
watch(
  () => [props.enabled, props.busy, props.interval, props.scope],
  () => {
    if (!props.enabled && !props.busy) budget.delete(key())
    schedule()
  },
)
onHide(() => {
  visible = false
  cancel()
})
onShow(() => {
  if (!visible) {
    visible = true
    resume()
  }
})
onUnmounted(() => {
  mounted = false
  cancel()
  uni.offNetworkStatusChange?.(network)
})
</script>
<template><view hidden aria-hidden="true" /></template>

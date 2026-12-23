<script setup lang="ts">
import { getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

const props = defineProps<{ value: string }>()
const component = getCurrentInstance()?.proxy
const clipped = ref('')
const probe = ref('')
let run = 0
// 在实际槽宽中测量，完整称呼保留给读屏和命令。运行库不支持字素切分时保留组合字符。
function segments(s: string) {
  const Segmenter =
    typeof Intl !== 'undefined' &&
    (
      Intl as {
        Segmenter?: new (
          locale: string,
          options: { granularity: 'grapheme' },
        ) => { segment: (text: string) => Iterable<{ segment: string }> }
      }
    ).Segmenter
  if (Segmenter)
    return Array.from(
      new Segmenter('zh', { granularity: 'grapheme' }).segment(s),
      (part) => part.segment,
    )
  const parts: string[] = []
  for (const point of s) {
    const last = parts.length - 1
    const cp = point.codePointAt(0)!
    if (
      last >= 0 &&
      ((cp >= 0x300 && cp <= 0x36f) ||
        cp === 0x200d ||
        (cp >= 0xfe00 && cp <= 0xfe0f) ||
        (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
        parts[last]?.endsWith('\u200d'))
    )
      parts[last] += point
    else parts.push(point)
  }
  return parts
}
async function measure() {
  const ticket = ++run
  const full = props.value
  clipped.value = ''
  if (!component || !full) return
  async function fits(text: string) {
    probe.value = text
    await nextTick()
    if (!component || ticket !== run) return
    const query = uni.createSelectorQuery().in(component)
    query.select('.name-probe').boundingClientRect()
    query.select('.name-area').boundingClientRect()
    return new Promise<boolean | undefined>((resolve) =>
      query.exec(([a, b]: ({ width: number } | null)[]) =>
        resolve(ticket === run && a && b?.width ? a.width <= b.width + 0.5 : undefined),
      ),
    )
  }
  if ((await fits(full)) === false) {
    const points = segments(full)
    let low = 0,
      high = points.length - 1
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      const ok = await fits(points.slice(0, mid).join('') + '……')
      if (ok === undefined) return
      if (ok) low = mid
      else high = mid - 1
    }
    if (ticket === run) clipped.value = points.slice(0, low).join('') + '……'
  }
  if (ticket === run) probe.value = ''
}
watch(() => props.value, measure)
onMounted(() => {
  void measure()
  uni.onWindowResize?.(measure)
})
onUnmounted(() => {
  run++
  uni.offWindowResize?.(measure)
})
</script>
<template>
  <view class="name-area" :aria-label="value"
    ><text>{{ clipped || value }}</text
    ><text class="name-probe" aria-hidden="true">{{ probe }}</text></view
  >
</template>
<style scoped>
.name-area {
  display: block;
  position: relative;
  width: 100%;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 24rpx;
  font-weight: 400;
  opacity: 0.85;
}
.name-probe {
  position: absolute;
  left: 0;
  top: 0;
  visibility: hidden;
  white-space: nowrap;
  width: auto;
}
</style>

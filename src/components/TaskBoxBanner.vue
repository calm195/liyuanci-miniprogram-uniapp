<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { BoxEvent } from '@/types/task-box'
import { revealed } from '@/utils/task-box'
import { displayTime } from '@/utils/time'
import { boxTag } from '@/utils/wish'

const props = defineProps<{ event: BoxEvent; compact?: boolean; days?: number }>()
const opened = computed(() => revealed(props.event.phase))
const description = computed(() => (props.compact ? props.event.description.trim() : ''))
const entryLabel = computed(() => {
  if (opened.value) return '任务卡已揭晓'
  if (props.days) return `距开启${props.days}天`
  return '正在更新…'
})
const clipped = ref('')
const probe = ref('')
const component = getCurrentInstance()?.proxy
let sequence = 0

async function measureDescription() {
  const run = ++sequence
  clipped.value = ''
  const full = description.value
  if (!full || !component) return

  async function fits(value: string) {
    if (run !== sequence) return undefined
    probe.value = value
    await nextTick()
    if (run !== sequence || !component) return undefined
    const query = uni.createSelectorQuery().in(component)
    query.select('.description-probe').boundingClientRect()
    query.select('.description-limit').boundingClientRect()
    return new Promise<boolean | undefined>((resolve) =>
      query.exec(([text, limit]: ({ height?: number } | null)[]) => {
        const height = text?.height
        const budget = limit?.height
        resolve(
          run === sequence && height !== undefined && budget ? height <= budget + 0.5 : undefined,
        )
      }),
    )
  }

  if ((await fits(full)) === false) {
    // 用原生排版量出两行容得下的最长前缀，把两个省略号计入实际宽度。
    const characters = Array.from(full)
    let low = 0
    let high = characters.length - 1
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      const result = await fits(characters.slice(0, mid).join('').trimEnd() + '……')
      if (result === undefined) return
      if (result) low = mid
      else high = mid - 1
    }
    if (run === sequence) clipped.value = characters.slice(0, low).join('').trimEnd() + '……'
  }
  if (run === sequence) probe.value = ''
}

watch(description, () => void measureDescription())
onMounted(() => {
  void measureDescription()
  if (props.compact) uni.onWindowResize?.(measureDescription)
})
onUnmounted(() => {
  sequence++
  if (props.compact) uni.offWindowResize?.(measureDescription)
})
</script>

<template>
  <view class="box-banner" :class="{ compact }">
    <view class="box-corners">
      <text class="box-tag">{{ boxTag(event.tag) }}</text>
      <text class="box-stage" :class="{ opened }">{{ opened ? '已开盒' : '封存中' }}</text>
    </view>
    <view class="box-body">
      <view class="box-copy">
        <view class="box-title box-clamp">{{ event.name }}</view>
        <view v-if="description" class="box-description box-clamp">{{
          clipped || description
        }}</view>
        <view v-if="description" class="description-measure" aria-hidden="true">
          <view class="box-description description-probe">{{ probe }}</view>
          <view class="description-limit" />
        </view>
        <text v-if="compact" class="box-action"
          >{{ entryLabel }} · {{ displayTime(event.opens_at) }} 开盒</text
        >
      </view>
      <image
        class="box-art"
        mode="aspectFit"
        aria-hidden="true"
        :src="opened ? '/static/illustrations/open-box.svg' : '/static/illustrations/box.svg'"
      />
    </view>
  </view>
</template>

<style scoped>
.box-banner {
  border-radius: 32rpx;
  padding: 24rpx 28rpx;
  background: linear-gradient(120deg, #d9f4e5, #c7efdf);
  color: #164534;
}
.box-banner.compact {
  margin-bottom: 22rpx;
}
.box-corners {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16rpx;
  margin-bottom: 10rpx;
}
.box-tag,
.box-stage {
  display: block;
  padding: 4rpx 15rpx;
  border-radius: 999rpx;
  font-size: 23rpx;
  line-height: 1.4;
  white-space: nowrap;
}
.box-tag {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  background: #effaf2;
}
.box-stage {
  flex-shrink: 0;
  background: #fae9ca;
  color: #73470f;
}
.box-stage.opened {
  background: #effaf2;
  color: #175b42;
}
.box-body {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.box-copy {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.box-clamp {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.box-title {
  font-size: 36rpx;
  font-weight: 750;
  line-height: 1.35;
}
.box-description {
  font-size: 25rpx;
  line-height: 40rpx;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  color: #305647;
}
.box-title + .box-description {
  margin-top: 5rpx;
}
.description-measure {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  visibility: hidden;
  pointer-events: none;
}
.description-limit {
  height: 80rpx;
}
.box-action {
  display: block;
  margin-top: 8rpx;
  color: #155441;
  font-size: 25rpx;
  font-weight: 650;
  line-height: 1.5;
}
.box-art {
  width: 29%;
  height: 108rpx;
  flex: none;
}
.compact .box-art {
  width: 32%;
  height: 156rpx;
}
</style>

<script setup lang="ts">
import { ref } from 'vue'
import { onPageScroll, onLoad } from '@dcloudio/uni-app'
import TaskPreview from '@/pages/task-box/preview/TaskPreview.vue'
import { campaigns, scenes, type Scene } from '@/pages/task-box/preview/samples'
const sample = ref<keyof typeof campaigns>('regular')
const scene = ref<Scene>('home')
const preview = ref<InstanceType<typeof TaskPreview>>()
const names = [
  ...scenes.map((s) => s[1]),
  '切换愿主与朋友视角',
  '模拟到期开盒',
  '切换至通用样例',
  '切换至新年样例',
]
const title = ref('鲤愿池')
const top = uni.getSystemInfoSync().statusBarHeight || 20
function pick(event: { detail: { value: string | number } }) {
  const i = Number(event.detail.value)
  if (i === scenes.length) return preview.value?.changeRole()
  if (i === scenes.length + 1) return preview.value?.reveal()
  if (i >= scenes.length + 2) {
    sample.value = i === scenes.length + 2 ? 'regular' : 'newyear'
    return
  }
  const next = scenes[i][0]
  if (next === scene.value) preview.value?.reset()
  else scene.value = next
}
function change(name: string) {
  title.value = name
}
onLoad((q) => {
  sample.value = q?.sample === 'newyear' ? 'newyear' : 'regular'
  scene.value = scenes.find((s) => s[0] === q?.scene)?.[0] ?? 'home'
})
onPageScroll((e) => preview.value?.recordScroll(e.scrollTop))
</script>
<template>
  <view :style="{ paddingTop: top + 'px' }" class="bar">
    <view
      class="back"
      :style="{ visibility: title === '鲤愿池' ? 'hidden' : 'visible' }"
      role="button"
      @click="preview?.back()"
      >‹</view
    >
    <picker :range="names" @change="pick"><view class="select">切换场景 ▾</view></picker>
    <view class="caption">{{ title }}</view>
  </view>
  <TaskPreview ref="preview" :sample="sample" :system-top="top" :scene="scene" @change="change" />
</template>
<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 10;
  height: auto;
  display: flex;
  align-items: center;
  background: #fefdf9;
  color: #222a32;
}
.back {
  font-size: 28px;
  width: 36px;
  line-height: 44px;
  text-align: center;
}
.select {
  color: #ae4a35;
  font-size: 13px;
  line-height: 44px;
}
.caption {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-size: 16px;
  font-weight: 650;
  pointer-events: none;
}
</style>

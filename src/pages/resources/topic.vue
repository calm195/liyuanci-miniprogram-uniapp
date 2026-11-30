<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import LearningRow from '@/components/LearningRow.vue'
import LearningHero from '@/components/LearningHero.vue'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { listEntries } from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { collectLearningPages, learningLink } from '@/utils/learning'
import { topicNames } from '@/types/learning'
import type { LearningEntry, TopicGroup } from '@/types/learning'
const group = ref<TopicGroup | null>(null),
  items = ref<LearningEntry[]>([])
onLoad((query) => {
  const value = query?.group
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(topicNames, value))
    group.value = value as TopicGroup
})
const page = useLearningScreen(
  async (active) => {
    if (!group.value) throw new Error('专题入口无效。')
    const all = await collectLearningPages((cursor) => listEntries({ cursor, limit: 50 }), active)
    if (active()) items.value = all.filter((e) => e.group === group.value)
  },
  () => {
    items.value = []
  },
  () => {},
)
const { ready, gate, busy, error, notice } = page
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :gate="gate"
      :busy="busy"
      :notice="notice"
      :error="error"
      @retry="page.reload()"
    /><view v-if="ready && group" class="learning-stack"
      ><LearningHero :title="topicNames[group]" description="选择方向，查看说明及相关资料。" /><view
        v-if="items.length"
        class="learning-rows"
        ><LearningRow
          v-for="e in items"
          :key="e.id"
          :url="learningLink('results', { entry_id: e.id })"
          :title="e.name"
          :subtitle="e.entry_type === 'guide' ? '资格说明与关联资料' : '浏览该方向资料'" /></view
      ><text v-if="!items.length" class="ui-state">该专题暂无可用入口。</text></view
    ></AppPage
  >
</template>

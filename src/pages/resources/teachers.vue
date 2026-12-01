<script setup lang="ts">
import { ref } from 'vue'
import LearningRow from '@/components/LearningRow.vue'
import LearningHero from '@/components/LearningHero.vue'
import AppPage from '@/components/AppPage.vue'
import LearningSearch from '@/components/LearningSearch.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { listTeachers } from '@/api/learning'
import { useLearningList } from '@/composables/use-learning-list'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { learningLink } from '@/utils/learning'
const keyword = ref(''),
  submitted = ref('')
const list = useLearningList((cursor) =>
  listTeachers({ limit: 20, cursor, q: submitted.value || undefined }),
)
const page = useLearningScreen(list.read, list.clear, () => {
  keyword.value = ''
  submitted.value = ''
  list.reset()
})
const { ready, gate, busy, notice, error, canApply } = page
function search() {
  submitted.value = keyword.value.trim()
  list.reset()
  return page.reload(true)
}
async function more() {
  if (busy.value) return
  busy.value = true
  const active = page.ticket()
  try {
    await list.more(active)
  } catch (err) {
    if (active()) page.fail(err)
  } finally {
    if (active()) busy.value = false
  }
}
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :gate="gate"
      :busy="busy"
      :notice="notice"
      :error="error"
      @retry="page.reload()"
    /><view v-if="ready" class="learning-stack"
      ><LearningHero
        title="教师名录"
        description="按姓名或学院查找教师，查看对应开课。"
      /><LearningSearch v-model="keyword" label="搜索教师姓名或学院" @search="search" />
      <navigator
        v-if="canApply"
        id="add-teacher"
        class="learning-primary"
        :url="learningLink('application-form', { type: 'teacher', name: submitted })"
        >新增教师</navigator
      >
      <view v-if="list.rows.value.length" class="learning-rows"
        ><LearningRow
          v-for="t in list.rows.value"
          :key="t.id"
          :url="learningLink('teacher', { id: t.id })"
          :title="t.name"
          :subtitle="t.college_name" /></view
      ><text v-if="!busy && !error && !list.rows.value.length" class="ui-state">未找到教师。</text
      ><button
        v-if="list.cursor.value"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('learning-teachers-more')"
        @click="runPageAction(more, 'learning-teachers-more')"
      >
        加载更多
      </button></view
    ></AppPage
  >
</template>

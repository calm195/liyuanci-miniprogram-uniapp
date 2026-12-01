<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import LearningRow from '@/components/LearningRow.vue'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { getTeacher } from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { learningLink } from '@/utils/learning'
import { courseTypes, creditLabel } from '@/types/learning'
import type { TeacherDetail } from '@/types/learning'
const id = ref(''),
  teacher = ref<TeacherDetail | null>(null)
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id : ''
})
const page = useLearningScreen(
  async (active) => {
    const t = await getTeacher(id.value)
    if (active()) teacher.value = t
  },
  () => {
    teacher.value = null
  },
  () => {},
)
const { ready, gate, busy, error, notice, canApply } = page
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :gate="gate"
      :busy="busy"
      :notice="notice"
      :error="error"
      @retry="page.reload()"
    /><view v-if="ready && teacher" class="learning-stack"
      ><view class="learning-card"
        ><text class="learning-tag">开课教师</text
        ><text class="learning-title">{{ teacher.name }}</text
        ><text class="learning-meta">{{ teacher.college_name }}</text></view
      >
      <view class="learning-section"
        ><text class="learning-heading">开设课程</text>
        <navigator
          v-if="canApply"
          id="add-teaching-course"
          class="learning-primary"
          :url="learningLink('application-form', { type: 'offering', teacher_id: teacher.id })"
          >补充任教课程</navigator
        ><view v-if="teacher.courses.length" class="learning-rows"
          ><LearningRow
            v-for="c in teacher.courses"
            :key="c.id"
            :url="
              learningLink('course', {
                id: c.id,
                offering_id: c.offering_id,
                teacher_id: teacher.id,
              })
            "
            :title="c.name"
            :subtitle="courseTypes[c.type]"
            :badge="creditLabel(c)" /></view></view
      ><text v-if="!teacher.courses.length" class="ui-state">暂无开课记录。</text></view
    ></AppPage
  >
</template>

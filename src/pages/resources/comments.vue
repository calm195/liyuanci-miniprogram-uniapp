<script setup lang="ts">
import { ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningComments from '@/components/LearningComments.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { getCourse } from '@/api/learning'
import { useLearningComments } from '@/composables/use-learning-comments'
import { useLearningScreen } from '@/composables/use-learning-screen'
import type { Offering } from '@/types/learning'
import { learningCommentPageSize } from '@/utils/learning-comments'
import { resourceId } from '@/utils/resource-schema'
import { session } from '@/utils/session'

const courseId = ref('')
const offeringId = ref('')
const offering = ref<Offering | null>(null)

onLoad((query) => {
  courseId.value = typeof query?.id === 'string' ? query.id.toLowerCase() : ''
  offeringId.value = typeof query?.offering_id === 'string' ? query.offering_id.toLowerCase() : ''
})

const page = useLearningScreen(
  async (active) => {
    if (!resourceId(courseId.value) || !resourceId(offeringId.value)) {
      throw new Error('这条任课记录当前不可查看。')
    }
    const course = await getCourse(courseId.value)
    if (!active()) return
    const current = course.offerings.find((item) => item.id === offeringId.value)
    if (!current) throw new Error('这条任课记录当前不可查看。')
    offering.value = current
  },
  () => {
    offering.value = null
    comments.clearView()
  },
  () => {},
  () => comments.load(),
)
const { ready, gate, busy, error } = page
const comments = useLearningComments(
  offeringId,
  page.ticket,
  () => [session.getEpoch(), page.user.user?.id, page.user.user?.verification].join(':'),
  learningCommentPageSize,
)
</script>

<template>
  <AppPage learning responsive-padding>
    <LearningPageStatus :gate="gate" :busy="busy" :error="error" @retry="page.reload()" />
    <view v-if="ready && offering" class="learning-stack">
      <view id="learning-comments-context" class="learning-card">
        <text class="learning-title">{{ offering.course_name }}</text>
        <text class="learning-meta">{{ offering.teacher_name }} · {{ offering.college_name }}</text>
      </view>
      <LearningComments :offering="offering" :comments="comments" full />
    </view>
  </AppPage>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningComments from '@/components/LearningComments.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { getCourse } from '@/api/learning'
import { useLearningComments } from '@/composables/use-learning-comments'
import { useLearningScreen } from '@/composables/use-learning-screen'
import type { CourseDetail, Offering } from '@/types/learning'
import { learningCommentPageSize } from '@/utils/learning-comments'
import { resourceId } from '@/utils/resource-schema'
import { session } from '@/utils/session'

const courseId = ref('')
const whole = ref(false)
const courseInfo = ref<CourseDetail | null>(null)
const offeringId = ref('')
const offering = ref<Offering | null>(null)

onLoad((query) => {
  whole.value = query?.scope === 'course'
  if (whole.value) uni.setNavigationBarTitle({ title: '课程短评' })
  courseId.value = typeof query?.id === 'string' ? query.id.toLowerCase() : ''
  offeringId.value = typeof query?.offering_id === 'string' ? query.offering_id.toLowerCase() : ''
})

const page = useLearningScreen(
  async (active) => {
    if (!resourceId(courseId.value) || (!whole.value && !resourceId(offeringId.value))) {
      throw new Error('这条任课记录当前不可查看。')
    }
    const course = await getCourse(courseId.value)
    if (!active()) return
    if (whole.value) {
      courseInfo.value = course
      return
    }
    const current = course.offerings.find((item) => item.id === offeringId.value)
    if (!current) throw new Error('这条任课记录当前不可查看。')
    offering.value = current
  },
  () => {
    courseInfo.value = null
    offering.value = null
    comments.clearView()
  },
  () => {},
  () => comments.load(),
)
const { ready, gate, busy, error } = page
const comments = useLearningComments(
  computed(() => (whole.value ? courseId.value : offeringId.value)),
  page.ticket,
  () => [session.getEpoch(), page.user.user?.id, page.user.user?.verification].join(':'),
  learningCommentPageSize,
  () => (whole.value ? 'course' : 'offering'),
)
</script>

<template>
  <AppPage learning responsive-padding>
    <LearningPageStatus :gate="gate" :busy="busy" :error="error" @retry="page.reload()" />
    <view v-if="ready && courseInfo" class="learning-stack">
      <view class="learning-card"
        ><text class="learning-title">{{ courseInfo.name }}</text></view
      >
      <LearningComments :course="courseInfo" :comments="comments" full />
    </view>
    <view v-else-if="ready && offering" class="learning-stack">
      <view id="learning-comments-context" class="learning-card">
        <text class="learning-title">{{ offering.course_name }}</text>
        <text class="learning-meta">{{ offering.teacher_name }} · {{ offering.college_name }}</text>
      </view>
      <LearningComments :offering="offering" :comments="comments" full />
    </view>
  </AppPage>
</template>

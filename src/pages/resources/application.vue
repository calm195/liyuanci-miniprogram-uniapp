<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { getLearningApplication } from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import {
  creditCategories,
  applicationStates,
  applicationKinds,
  applicationOutcomes,
  applicationVoteStates,
  teachingStyles,
  courseTypes,
  type LearningApplication,
} from '@/types/learning'
import {
  applicationTitle,
  gradingKeys,
  gradingLabels,
  publishedApplicationLink,
} from '@/utils/learning-application'
import { learningLink } from '@/utils/learning'
import { displayTime } from '@/utils/time'
const id = ref(''),
  a = ref<LearningApplication | null>(null)
onLoad((q) => {
  id.value = typeof q?.id === 'string' ? q.id : ''
})
const page = useLearningScreen(
  async (active) => {
    const result = await getLearningApplication(id.value)
    if (active()) a.value = result
  },
  () => {
    a.value = null
  },
  () => {},
)
const { busy, ready, error, notice, gate, canApply } = page
const has = (obj: object | undefined, key: string) =>
  !!obj && Object.prototype.hasOwnProperty.call(obj, key)
const target = computed(() => (a.value ? publishedApplicationLink(a.value) : ''))
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :busy="busy"
      :error="error"
      :notice="notice"
      :gate="gate"
      @retry="page.reload()"
    />
    <view v-if="ready && a" class="learning-stack"
      ><view class="learning-card"
        ><text class="learning-tag">{{ applicationStates[a.status] }}</text
        ><text class="learning-title">{{ applicationTitle(a) }}</text
        ><text class="learning-meta"
          >{{ applicationKinds[a.type] }} · {{ displayTime(a.submitted_at) }} 提交</text
        >
        <text v-if="a.decided_at" class="learning-meta">{{ displayTime(a.decided_at) }} 处理</text>
        <text v-if="a.status === 'pending'" class="learning-meta">已提交，等待审核。</text>
        <text v-if="a.result" class="learning-subheading">{{
          applicationOutcomes[a.result.outcome]
        }}</text>
        <navigator v-if="target" id="published-record" class="learning-primary" :url="target"
          >查看已发布记录</navigator
        ><text v-else-if="a.status === 'approved'" class="learning-meta">当前不可查看</text>
        <text v-if="a.rejection_reason" class="learning-subheading">驳回原因</text
        ><text v-if="a.rejection_reason">{{ a.rejection_reason }}</text></view
      >
      <view class="learning-card"
        ><text class="learning-heading">本次提交</text
        ><text v-if="a.type === 'teacher'">所属学院 · {{ a.facts.college_name }}</text
        ><text v-if="a.type === 'course' && a.facts.type"
          >课程类型 · {{ courseTypes[a.facts.type] }}</text
        ><template v-if="a.type === 'course'">
          <text v-if="has(a.facts, 'credits')"
            >学分 · {{ a.facts.credits == null ? '未登记' : a.facts.credits + '分' }}</text
          >
          <text v-if="a.facts.type === 'general_elective' && has(a.facts, 'credit_category')"
            >学分类别 ·
            {{
              a.facts.credit_category ? creditCategories[a.facts.credit_category] : '未登记'
            }}</text
          ></template
        >
        <template v-if="a.type === 'course_credit' && a.facts.base && a.facts.changes">
          <text
            >提交时学分 ·
            {{ a.facts.base.credits == null ? '待补充' : a.facts.base.credits + '分' }}</text
          >
          <text
            >申请学分 ·
            {{
              !has(a.facts.changes, 'credits')
                ? '本次未修改'
                : a.facts.changes.credits == null
                  ? '申请清空'
                  : a.facts.changes.credits + '分'
            }}</text
          >
          <template v-if="a.facts.course_type === 'general_elective'"
            ><text
              >提交时类别 ·
              {{
                a.facts.base.credit_category
                  ? creditCategories[a.facts.base.credit_category]
                  : '待补充'
              }}</text
            >
            <text
              >申请类别 ·
              {{
                !has(a.facts.changes, 'credit_category')
                  ? '本次未修改'
                  : a.facts.changes.credit_category
                    ? creditCategories[a.facts.changes.credit_category]
                    : '申请清空'
              }}</text
            ></template
          > </template
        ><template v-if="a.type === 'offering'"
          ><text>教师 · {{ a.facts.teacher_name }}（{{ a.facts.college_name }}）</text
          ><text>课程 · {{ a.facts.course_name }}</text
          ><text
            >课室周数 ·
            {{ a.facts.classroom_weeks == null ? '未填写' : a.facts.classroom_weeks + ' 周' }}</text
          ><text
            >实验周数 ·
            {{
              a.facts.lab_weeks == null
                ? '未填写'
                : a.facts.lab_weeks === 0
                  ? '0 周 · 无实验'
                  : a.facts.lab_weeks + ' 周'
            }}</text
          ><view v-if="a.facts.grading" class="learning-score"
            ><view v-for="k in gradingKeys" :key="k" class="learning-score-cell"
              ><text>{{ a.facts.grading[k] }}%</text
              ><text class="learning-meta">{{ gradingLabels[k] }}</text></view
            ></view
          ><text v-else class="learning-meta">本次未填写计分占比。</text
          ><text>本次选择 · {{ a.vote_choice ? teachingStyles[a.vote_choice] : '未投票' }}</text
          ><text v-if="a.vote_choice" class="learning-meta">{{
            applicationVoteStates[a.vote_state]
          }}</text></template
        >
        <text v-if="a.note" class="learning-subheading">核对说明</text
        ><text v-if="a.note">{{ a.note }}</text></view
      >
      <navigator
        v-if="a.status === 'rejected' && canApply"
        id="resubmit"
        class="learning-primary"
        :url="learningLink('application-form', { type: a.type, resubmits_id: a.id })"
        >修改后重新提交</navigator
      >
      <navigator
        v-if="a.resubmits_id"
        class="ui-link"
        :url="learningLink('application', { id: a.resubmits_id })"
        >查看上一次申请</navigator
      >
      <navigator class="ui-link" :url="learningLink('applications')"
        >查看我补充的课程信息</navigator
      ></view
    ></AppPage
  >
</template>

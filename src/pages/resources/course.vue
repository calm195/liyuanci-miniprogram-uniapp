<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { getCourse, putStyle } from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { learningLink } from '@/utils/learning'
import { resourceCommandKey } from '@/utils/resources'
import { RequestError } from '@/utils/request'
import { useLearningVotes } from '@/stores/learning-votes'
import { courseTypes, creditCategories, teachingStyles } from '@/types/learning'
import type { CourseDetail, TeachingStyle } from '@/types/learning'
const id = ref(''),
  preferredTeacher = ref(''),
  selected = ref(''),
  course = ref<CourseDetail | null>(null)
const votes = useLearningVotes()
let routeOffering = '',
  routeTeacher = ''
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id.toLowerCase() : ''
  selected.value = typeof query?.offering_id === 'string' ? query.offering_id.toLowerCase() : ''
  preferredTeacher.value =
    typeof query?.teacher_id === 'string' ? query.teacher_id.toLowerCase() : ''
  routeOffering = selected.value
  routeTeacher = preferredTeacher.value
})
const page = useLearningScreen(
  async (active) => {
    const c = await getCourse(id.value)
    if (!active()) return
    // 带开课或教师标识的入口只显示该目标，避免从过期链接误评另一位教师。
    const target = selected.value
      ? c.offerings.find((o) => o.id === selected.value)
      : preferredTeacher.value
        ? c.offerings.find((o) => o.teacher_id === preferredTeacher.value)
        : c.offerings[0]
    if (
      (selected.value || preferredTeacher.value) &&
      (!target || (preferredTeacher.value && target.teacher_id !== preferredTeacher.value))
    )
      throw new Error('这条任课记录当前不可查看。')
    course.value = c
    selected.value = target?.id ?? ''
  },
  () => {
    course.value = null
  },
  () => {
    selected.value = routeOffering
    preferredTeacher.value = routeTeacher
  },
)
const { ready, gate, busy, error, notice, canApply } = page
const offering = computed(() => course.value?.offerings.find((o) => o.id === selected.value))
const pending = computed(() => votes.style[selected.value])
watch(
  () => votes.styleRefresh,
  async (refresh) => {
    if (!refresh || refresh.courseId !== id.value) return
    // 写入完成时可能已有一轮读取在途。替换它，避免旧读覆盖已确认的评价。
    const loading = page.reload()
    const active = page.ticket()
    await loading
    if (
      active() &&
      !error.value &&
      offering.value?.id === refresh.offeringId &&
      offering.value.can_vote &&
      refresh.notice
    )
      notice.value = refresh.notice
  },
  { flush: 'sync' },
)
const gradingLabels = { regular: '平时', exam: '考试', paper: '论文', lab: '实验' }
const commonKinds = { courseware: '课件', notes: '笔记' } as const,
  examKinds = { midterm_exam: '期中试卷', final_exam: '期末试卷' } as const
function choose(id: string) {
  preferredTeacher.value = ''
  selected.value = id
  notice.value = ''
  error.value = ''
}
async function vote(target?: TeachingStyle) {
  const item = offering.value
  if (!item || !item.can_vote || pending.value?.sending || busy.value || !ready.value) return
  let command = votes.style[item.id]
  if (target) {
    if (command) return
    command = {
      id: item.id,
      protocol: '2.2',
      key: resourceCommandKey(),
      style: item.my_style === target ? null : target,
      version: item.my_style_version,
      sending: false,
    }
  }
  if (!command) return
  const active = page.ticket()
  const current = { ...command, sending: true }
  votes.style[item.id] = current
  notice.value = ''
  error.value = ''
  try {
    const receipt = await putStyle(
      item.id,
      current.style,
      current.version,
      current.key,
      current.protocol || 'legacy',
    )
    if (votes.style[item.id]?.key !== current.key) return
    delete votes.style[item.id]
    if (!active() || !course.value) {
      votes.styleRefresh = {
        courseId: item.course_id,
        offeringId: item.id,
        notice: '风格评价已核实。',
      }
      return
    }
    course.value = {
      ...course.value,
      offerings: course.value.offerings.map((o) => (o.id === item.id ? { ...o, ...receipt } : o)),
    }
    if (selected.value === item.id)
      notice.value = receipt.my_style ? '风格评价已保存。' : '风格评价已取消。'
  } catch (failure) {
    if (votes.style[item.id]?.key !== current.key) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    const definite = status >= 400 && status < 500 && ![403, 408, 429].includes(status)
    if (definite) delete votes.style[item.id]
    else votes.style[item.id] = { ...current, sending: false }
    if ([403, 404, 409].includes(status)) {
      votes.styleRefresh = {
        courseId: item.course_id,
        offeringId: item.id,
        notice: status === 409 ? '评价已变化，请根据最新票数重新选择。' : undefined,
      }
    } else if (active() && (selected.value === item.id || definite)) page.fail(failure)
  }
}
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :busy="busy"
      :gate="gate"
      :error="error"
      :notice="notice"
      @retry="page.reload()"
    /><view v-if="ready && course" class="learning-stack"
      ><view class="learning-card"
        ><text class="learning-tag">{{ courseTypes[course.type] }}</text
        ><text class="learning-title">{{ course.name }}</text
        ><text class="learning-meta"
          >学分 · {{ course.credits === null ? '待补充' : course.credits + '分' }}</text
        >
        <text v-if="course.type === 'general_elective'" class="learning-meta"
          >学分类别 ·
          {{ course.credit_category ? creditCategories[course.credit_category] : '待补充' }}</text
        >
        <text class="learning-meta">{{ course.offerings.length }} 位开课教师</text>
        <navigator
          v-if="canApply"
          id="edit-credits"
          class="ui-link"
          :url="learningLink('application-form', { type: 'course_credit', course_id: course.id })"
          >完善学分信息</navigator
        ></view
      >
      <view class="learning-section"
        ><text class="learning-heading">开课教师</text>
        <navigator
          v-if="canApply"
          id="add-offering"
          class="learning-primary"
          :url="learningLink('application-form', { type: 'offering', course_id: course.id })"
          >补充任课教师</navigator
        ><template v-if="offering"
          ><view class="learning-chips"
            ><button
              v-for="o in course.offerings"
              :key="o.id"
              :aria-pressed="o.id === selected"
              :class="{ 'is-active': o.id === selected }"
              :loading="isPageActionPending('learning-offering:' + o.id)"
              @click="runPageAction(() => choose(o.id), 'learning-offering:' + o.id)"
            >
              {{ o.teacher_name
              }}{{
                course.offerings.some(
                  (other) => other.id !== o.id && other.teacher_name === o.teacher_name,
                )
                  ? ' · ' + o.college_name
                  : ''
              }}
            </button></view
          ><view class="learning-card"
            ><text class="learning-row-title">{{ offering.teacher_name }}</text
            ><text class="learning-meta">{{ offering.college_name }}</text>
            <navigator
              v-if="
                canApply &&
                (offering.grading === null ||
                  offering.classroom_weeks === null ||
                  offering.lab_weeks === null)
              "
              id="fill-offering"
              class="ui-link"
              :url="
                learningLink('application-form', {
                  type: 'offering',
                  course_id: course.id,
                  teacher_id: offering.teacher_id,
                  offering_id: offering.id,
                })
              "
              >补充教学信息</navigator
            >
            <view class="learning-facts"
              ><text>课室教学</text
              ><text>{{
                offering.classroom_weeks === null ? '待补充' : offering.classroom_weeks + ' 周'
              }}</text>
              <text>实验教学</text
              ><text>{{
                offering.lab_weeks === null
                  ? '待补充'
                  : offering.lab_weeks === 0
                    ? '0 周 · 无实验'
                    : offering.lab_weeks + ' 周'
              }}</text></view
            >
            <text class="learning-subheading">计分占比</text
            ><view v-if="offering.grading" class="learning-score"
              ><view v-for="(label, code) in gradingLabels" :key="code" class="learning-score-cell"
                ><text class="learning-score-number">{{ offering.grading[code] }}%</text
                ><text class="learning-score-label">{{ label }}</text></view
              ></view
            ><text v-else class="learning-meta">计分占比待补充</text>
            <text class="learning-subheading">上课风格评价</text
            ><view class="learning-votes learning-styles" role="group" aria-label="上课风格评价"
              ><button
                v-for="(label, code) in teachingStyles"
                :key="code"
                :aria-pressed="offering.my_style === code"
                :class="{ 'is-active': offering.my_style === code }"
                :disabled="!offering.can_vote || !!pending || busy"
                :loading="isPageActionPending('learning-style:' + selected + ':' + code)"
                @click="runPageAction(() => vote(code), 'learning-style:' + selected + ':' + code)"
              >
                <text>{{ label }}</text
                ><text class="learning-tally">{{ offering.style_summary[code] }}</text>
              </button></view
            ><text class="learning-meta">{{
              offering.can_vote ? '可选一项，再次点击已选项可取消。' : '当前仅可查看评价。'
            }}</text
            ><button
              v-if="pending && !pending.sending && offering.can_vote"
              class="ui-button"
              :disabled="busy"
              :loading="isPageActionPending('learning-style-retry:' + selected)"
              @click="runPageAction(() => vote(), 'learning-style-retry:' + selected)"
            >
              核实本次风格评价</button
            ><view class="learning-actions"
              ><navigator
                class="learning-primary"
                :url="learningLink('results', { course_id: course.id, offering_id: offering.id })"
                >{{ offering.teacher_name }}老师专属资料 ›</navigator
              ></view
            ></view
          ></template
        ><text v-else class="ui-state">暂无开课教师。</text></view
      ><view class="learning-section"
        ><text class="learning-heading">课程通用资料</text
        ><view class="learning-grid"
          ><navigator
            v-for="(label, code) in commonKinds"
            :key="code"
            :url="learningLink('results', { course_id: course.id, scope: 'common', kind: code })"
            ><text>{{ label }}</text
            ><text class="learning-arrow" aria-hidden="true"> ›</text></navigator
          ></view
        ></view
      ><view class="learning-section"
        ><text class="learning-heading">本课程试卷</text
        ><view class="learning-grid"
          ><navigator
            v-for="(label, code) in examKinds"
            :key="code"
            :url="learningLink('results', { course_id: course.id, kind: code })"
            ><text>{{ label }}</text
            ><text class="learning-arrow" aria-hidden="true"> ›</text></navigator
          ></view
        ></view
      ></view
    ></AppPage
  >
</template>

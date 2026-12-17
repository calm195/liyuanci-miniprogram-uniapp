<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningComments from '@/components/LearningComments.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { rejectedLearningComment } from '@/api/comments'
import { getCourse, putStyle } from '@/api/learning'
import { useLearningComments } from '@/composables/use-learning-comments'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { learningLink } from '@/utils/learning'
import { resourceCommandKey } from '@/utils/resources'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { useLearningVotes } from '@/stores/learning-votes'
import { courseTypes, creditCategories, teachingStyles } from '@/types/learning'
import type { CourseDetail, TeachingStyle } from '@/types/learning'
const id = ref(''),
  selected = ref(''),
  course = ref<CourseDetail | null>(null)
const votes = useLearningVotes()
declare const wx: {
  enableAlertBeforeUnload?: (options: { message: string }) => void
  disableAlertBeforeUnload?: () => void
}
let routeOffering = '',
  routeTeacher = '',
  focus = '',
  resubmit = ''
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id.toLowerCase() : ''
  if (query?.scope === 'course' || (query?.scope === 'offering' && query?.offering_id)) {
    focus = query.scope === 'course' ? '#course-feedback' : '#teacher-feedback'
    resubmit = typeof query.resubmit === 'string' ? query.resubmit : ''
  }
  routeOffering = typeof query?.offering_id === 'string' ? query.offering_id.toLowerCase() : ''
  routeTeacher = typeof query?.teacher_id === 'string' ? query.teacher_id.toLowerCase() : ''
})
const page = useLearningScreen(
  async (active) => {
    const c = await getCourse(id.value)
    if (!active()) return
    // 固定任课的旧链接不可回退到其他老师。普通课程页保留可用课程，切换时清除原任课草稿。
    const fromRoute = c.offerings.find(
      (o) =>
        (!routeOffering || o.id === routeOffering) &&
        (!routeTeacher || o.teacher_id === routeTeacher),
    )
    if ((routeOffering || routeTeacher) && !fromRoute) throw new Error('这条任课记录当前不可查看。')
    course.value = c
    const previous = selected.value
    selected.value = (c.offerings.find((o) => o.id === previous) ?? fromRoute)?.id ?? ''
    if (previous && previous !== selected.value) notice.value = '原任课记录当前不可查看。'
  },
  () => {
    course.value = null
    comments.clearView()
    courseComments.clearView()
  },
  () => {
    selected.value = ''
    resubmit = ''
    focus = ''
  },
  async () => {
    const active = page.ticket()
    const original = selected.value
    await Promise.all([courseComments.load(), offering.value ? comments.load() : undefined])
    if (!resubmit || !focus || !active()) return
    const source = focus === '#course-feedback' ? 'course' : 'offering'
    const model = source === 'course' ? courseComments : comments
    const current = () => active() && (source === 'course' || selected.value === original)
    if (!current()) return
    try {
      const mine = model.mine.value
      const previous =
        mine?.id === resubmit
          ? mine
          : model.mayPublish.value
            ? await rejectedLearningComment(source, resubmit, id.value, original, current)
            : null
      if (!current()) return
      if (model.mayPublish.value && previous?.status === 'rejected' && !model.editor.value)
        model.compose(previous)
      else notice.value = '请核对本次发言资格和评论的最新状态。'
    } catch {
      if (current()) notice.value = '暂时无法核对原短评，请返回我的评论刷新后重试。'
    }
  },
  () => {
    const selector = focus
    focus = ''
    resubmit = ''
    return selector
  },
)
const { ready, gate, busy, error, notice, canApply } = page
const offering = computed(() => course.value?.offerings.find((o) => o.id === selected.value))
const subject = () =>
  [session.getEpoch(), page.user.user?.id, page.user.user?.verification].join(':')
const comments = useLearningComments(selected, page.ticket, subject)
const courseComments = useLearningComments(id, page.ticket, subject, undefined, () => 'course')
// #ifdef MP-WEIXIN
watch(
  () => comments.hasDraft.value || courseComments.hasDraft.value,
  (present) => {
    if (present) wx.enableAlertBeforeUnload?.({ message: '评论草稿尚未提交，是否放弃并离开？' })
    else wx.disableAlertBeforeUnload?.()
  },
  { flush: 'sync' },
)
// #endif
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
async function choose(offeringId: string) {
  if (offeringId === selected.value) return
  if (comments.hasDraft.value && !(await comments.guardDraft())) return
  if (!course.value?.offerings.some((item) => item.id === offeringId)) return
  selected.value = offeringId
  notice.value = ''
  error.value = ''
  await comments.load()
}
async function confirmLeave() {
  return comments.guardDraft(courseComments.prepareDiscard())
}
async function openCourseComments() {
  if (!course.value || !(await confirmLeave())) return
  const active = page.ticket()
  await page.rememberScroll()
  if (active())
    await uni.navigateTo({ url: learningLink('comments', { id: id.value, scope: 'course' }) })
}
async function openLearning(url: string) {
  if (!(await confirmLeave())) return
  await uni.navigateTo({ url })
}
async function openAllComments() {
  const current = offering.value
  if (!current || !(await confirmLeave())) return
  const active = page.ticket()
  await page.rememberScroll()
  if (!active() || offering.value?.id !== current.id) return
  await uni.navigateTo({
    url: learningLink('comments', { id: current.course_id, offering_id: current.id }),
  })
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
      ><view class="learning-card course-overview"
        ><image
          class="course-overview-art"
          src="/static/illustrations/pavilion.png"
          mode="aspectFill"
          aria-hidden="true"
        /><view class="course-overview-copy"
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
          <button
            v-if="canApply"
            id="edit-credits"
            class="ui-link"
            @click="
              openLearning(
                learningLink('application-form', { type: 'course_credit', course_id: course.id }),
              )
            "
          >
            完善学分信息
          </button></view
        ></view
      >
      <view id="course-feedback"
        ><LearningComments
          :course="course"
          :comments="courseComments"
          @open-all="openCourseComments"
      /></view>
      <view class="learning-section"
        ><view class="course-teachers-heading"
          ><text class="learning-heading">任课老师</text
          ><button
            v-if="offering"
            id="learning-teacher-profile"
            class="ui-link"
            @click="openLearning(learningLink('teacher', { id: offering.teacher_id }))"
          >
            教师档案 ›
          </button></view
        >
        <button
          v-if="canApply"
          id="add-offering"
          class="learning-primary"
          @click="
            openLearning(
              learningLink('application-form', { type: 'offering', course_id: course.id }),
            )
          "
        >
          补充任课教师</button
        ><view v-if="course.offerings.length" class="learning-chips course-teachers"
          ><button
            v-for="o in course.offerings"
            :id="'learning-offering-' + o.id"
            :key="o.id"
            :aria-pressed="o.id === selected"
            :class="{ 'is-active': o.id === selected }"
            :loading="isPageActionPending('learning-offering:' + o.id)"
            @click="runPageAction(() => choose(o.id), 'learning-offering:' + o.id)"
          >
            <text class="course-teacher-name">{{ o.teacher_name }}</text>
            <text class="learning-meta">{{ o.college_name }}</text>
          </button></view
        ><template v-if="offering"
          ><view class="learning-card"
            ><text class="learning-row-title">{{ offering.teacher_name }}</text
            ><text class="learning-meta">{{ offering.college_name }}</text>
            <button
              v-if="
                canApply &&
                (offering.grading === null ||
                  offering.classroom_weeks === null ||
                  offering.lab_weeks === null)
              "
              id="fill-offering"
              class="ui-link"
              @click="
                openLearning(
                  learningLink('application-form', {
                    type: 'offering',
                    course_id: course.id,
                    teacher_id: offering.teacher_id,
                    offering_id: offering.id,
                  }),
                )
              "
            >
              补充教学信息
            </button>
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
              核实本次风格评价
            </button></view
          ><view id="teacher-feedback"
            ><LearningComments
              :offering="offering"
              :comments="comments"
              @open-all="openAllComments" /></view
          ><view class="learning-actions course-resources"
            ><button
              class="learning-primary"
              @click="
                openLearning(
                  learningLink('results', { course_id: course.id, offering_id: offering.id }),
                )
              "
            >
              {{ offering.teacher_name }}老师专属资料 ›
            </button></view
          ></template
        ><text v-else class="ui-state">{{
          selected ? '这条任课记录当前不可查看，请选择其他老师。' : '暂无开课教师。'
        }}</text></view
      ><view class="learning-section"
        ><text class="learning-heading">课程通用资料</text
        ><view class="learning-grid"
          ><button
            v-for="(label, code) in commonKinds"
            :key="code"
            @click="
              openLearning(
                learningLink('results', { course_id: course.id, scope: 'common', kind: code }),
              )
            "
          >
            <text>{{ label }}</text
            ><text class="learning-arrow" aria-hidden="true"> ›</text>
          </button></view
        ></view
      ><view class="learning-section"
        ><text class="learning-heading">本课程试卷</text
        ><view class="learning-grid"
          ><button
            v-for="(label, code) in examKinds"
            :key="code"
            @click="openLearning(learningLink('results', { course_id: course.id, kind: code }))"
          >
            <text>{{ label }}</text
            ><text class="learning-arrow" aria-hidden="true"> ›</text>
          </button></view
        ></view
      ></view
    ></AppPage
  >
</template>
<style scoped>
.course-overview {
  position: relative;
  overflow: hidden;
  background: var(--learn-hero);
  min-height: 102px;
}
.course-overview-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  position: relative;
  max-width: 75%;
  gap: 2px;
}
.course-overview-art {
  position: absolute;
  top: 0;
  right: 0;
  width: 45%;
  height: 100%;
  opacity: 0.76;
  mask-image: linear-gradient(to right, transparent, #000 24%);
}
.course-teachers-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.course-teachers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(85px, 1fr));
  gap: 5px;
}
.course-teachers button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}
.course-teachers button.is-active {
  border-color: var(--learn-vote-line);
  background: var(--learn-mint);
  color: var(--learn-teal);
}
.course-resources {
  margin-top: 0;
}
.course-teacher-name {
  font-weight: 700;
}
.course-teachers-heading button.ui-link,
.course-overview button.ui-link,
.learning-card > button.ui-link {
  width: auto;
  min-height: 32px;
  margin: 0;
  padding: 1px 4px;
  border: 0;
  background: transparent;
  color: var(--learn-teal);
  font-size: 12px;
}
.learning-card > button.ui-link {
  align-self: flex-start;
}
.learning-grid button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 7px 10px;
  border: 1px solid var(--learn-line);
  border-radius: 8px;
  background: var(--learn-surface);
  color: var(--learn-ink);
  font-size: 13px;
}
button::after {
  border: 0;
}
</style>

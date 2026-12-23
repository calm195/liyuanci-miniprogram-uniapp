<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, nextTick, reactive, ref, toRaw, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import LearningPicker from '@/components/LearningPicker.vue'
import LearningRow from '@/components/LearningRow.vue'
import {
  listLearningColleges,
  listTeachers,
  listCourses,
  getOfferingContext,
  getCourse,
  getLearningApplication,
  submitLearningApplication,
} from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import {
  useLearningApplicationCommands,
  type SubmissionCommand,
} from '@/stores/learning-applications'
import {
  creditLabel,
  creditCategories,
  selectableCreditOptions,
  type CreditCategory,
  type Credits,
  applicationKinds,
  applicationStates,
  applicationVoteStates,
  courseTypes,
  teachingStyles,
  type ApplicationKind,
  type CatalogItem,
  type Teacher,
  type Course,
  type OfferingContext,
  type TeachingStyle,
} from '@/types/learning'
import {
  applicationDraft,
  applicationInput,
  DraftError,
  gradingKeys,
  gradingLabels,
  resubmissionDraft,
} from '@/utils/learning-application'
import { collectLearningPages, learningLink } from '@/utils/learning'
import { resourceCommandKey } from '@/utils/resources'
import { resourceId } from '@/utils/resource-schema'
import { RequestError } from '@/utils/request'
import { resourceFailure } from '@/composables/use-resource-page'
const kind = ref<ApplicationKind>('course'),
  parent = ref(''),
  routeValid = ref(false)
const isCatalogApplication = computed(() => kind.value === 'teacher' || kind.value === 'course')
const isCreditApplication = computed(() => kind.value === 'course_credit')
const draft = reactive(applicationDraft()),
  colleges = ref<CatalogItem[]>([]),
  teachers = ref<Teacher[]>([]),
  courses = ref<Course[]>([])
const ctx = ref<OfferingContext | null>(null)
const lockedOffering = ref(''),
  fixedTeacher = ref(''),
  fixedCourse = ref('')
const source = { teacher_id: '', course_id: '', offering_id: '' }
function restoreSource() {
  fixedTeacher.value = source.teacher_id
  fixedCourse.value = source.course_id
  draft.teacher_id = source.teacher_id
  draft.course_id = source.course_id
  lockedOffering.value = source.offering_id
}
const creditCourse = ref<Course | null>(null)
let creditBase: Course | null = null
let restoreChanges: Partial<Credits> | undefined
const categories = [
  { value: '', name: '暂未登记' },
  ...Object.entries(creditCategories).map(([value, name]) => ({ value, name })),
]
const selectedTeacher = computed(
  () => ctx.value?.teacher || teachers.value.find((t) => t.id === draft.teacher_id),
)
const selectedCourse = computed(
  () => ctx.value?.course || courses.value.find((c) => c.id === draft.course_id),
)
const contextBusy = ref(false),
  fieldError = ref(''),
  focusField = ref(''),
  contextError = ref(''),
  pendingId = ref(''),
  stale = ref(false)
const candidates = ref<{ id: string; name: string; label: string }[]>([]),
  duplicateError = ref('')
let candidateVersion = 0,
  contextVersion = 0,
  debounce: ReturnType<typeof globalThis.setTimeout> | undefined,
  reloadedParent = false
let baseline: { course: string; teacher: string; version: number; voteVersion: number } | null =
  null
const commandScope = ref('')
const commandStore = useLearningApplicationCommands()
const pending = computed(() => commandStore.commands[commandScope.value])
const tracked = ref<SubmissionCommand | null>(null)
const confirmed = computed(() => tracked.value?.result ?? null)
function recoverCommand(cmd: SubmissionCommand) {
  if (tracked.value?.key === cmd.key) return
  tracked.value = cmd
  Object.assign(draft, cmd.draft)
  reloadedParent = !!cmd.body.resubmits_id
  if (cmd.body.type === 'course_credit') restoreChanges = cmd.body.facts.changes
  if (cmd.body.facts.offering_id) lockedOffering.value = cmd.body.facts.offering_id
  if (cmd.body.type === 'offering')
    baseline = {
      teacher: draft.teacher_id,
      course: draft.course_id,
      version: cmd.body.expected_offering_version ?? 0,
      voteVersion: cmd.body.expected_vote_version ?? 0,
    }
}
const option = (value: string, name: string) => ({ value, name })
const collegeOptions = computed(() => [
  option('', '请选择学院'),
  ...colleges.value.map((c) => option(c.id, c.name)),
])
const teacherOptions = computed(() => [
  option('', '请选择教师'),
  ...teachers.value.map((t) => option(t.id, t.name + ' · ' + t.college_name)),
])
const courseOptions = computed(() => [
  option('', '请选择课程'),
  ...courses.value.map((c) =>
    option(c.id, c.name + ' · ' + courseTypes[c.type] + ' · ' + creditLabel(c)),
  ),
])
const typeOptions = [
  option('', '请选择课程类型'),
  ...Object.entries(courseTypes).map(([k, v]) => option(k, v)),
]
const courseCreditOptions = computed(() => {
  const current = creditCourse.value?.credits
  const options = [
    option('', current == null ? '暂不填写' : '清空学分'),
    ...selectableCreditOptions,
  ]
  for (const value of new Set([String(current ?? ''), draft.credits])) {
    if (!options.some((o) => o.value === value)) options.push(option(value, `${value}学分`))
  }
  return options
})
const categoryOptions = computed(() =>
  creditCourse.value?.credit_category
    ? [option('', '清空类别'), ...categories.slice(1)]
    : categories,
)
const showCreditCategory = computed(
  () => (isCreditApplication.value ? creditCourse.value?.type : draft.type) === 'general_elective',
)
const selectedCatalogOptions = computed(() => ({
  college:
    collegeOptions.value.find((o) => o.value === draft.college_id)?.name ??
    collegeOptions.value[0].name,
  type: typeOptions.find((o) => o.value === draft.type)?.name ?? typeOptions[0].name,
  credits: courseCreditOptions.value.find((o) => o.value === draft.credits)?.name,
  category:
    categoryOptions.value.find((o) => o.value === draft.credit_category)?.name ??
    categoryOptions.value[0].name,
}))
onLoad((q) => {
  if (
    q?.type !== 'teacher' &&
    q?.type !== 'course' &&
    q?.type !== 'offering' &&
    q?.type !== 'course_credit'
  )
    return
  kind.value = q.type
  parent.value = typeof q.resubmits_id === 'string' ? q.resubmits_id : ''
  source.teacher_id = typeof q.teacher_id === 'string' ? q.teacher_id : ''
  source.course_id = typeof q.course_id === 'string' ? q.course_id : ''
  source.offering_id = typeof q.offering_id === 'string' ? q.offering_id : ''
  restoreSource()
  draft.name = typeof q.name === 'string' ? q.name : ''
  if (
    [parent.value, lockedOffering.value, draft.teacher_id, draft.course_id].some(
      (id) => id && !resourceId(id),
    )
  )
    return
  commandScope.value = JSON.stringify([
    kind.value,
    parent.value,
    draft.teacher_id,
    draft.course_id,
    ...(lockedOffering.value ? [lockedOffering.value] : []),
  ])
  if (pending.value) recoverCommand(pending.value)
  routeValid.value = true
})
const page = useLearningScreen(read, clear, forget)
const { ready, busy, gate, notice, error, canApply } = page
const offering = computed(() => ctx.value?.offering)
const complete = computed(
  () =>
    offering.value != null &&
    offering.value.grading != null &&
    offering.value.classroom_weeks != null &&
    offering.value.lab_weeks != null,
)
const sum = computed(() => gradingKeys.reduce((total, k) => total + Number(draft[k] || 0), 0))
const showSubmit = computed(() =>
  kind.value === 'course_credit'
    ? !!creditCourse.value && !stale.value
    : kind.value !== 'offering' ||
      (ctx.value?.can_apply &&
        !contextBusy.value &&
        !stale.value &&
        !pendingId.value &&
        !complete.value),
)
function clear() {
  colleges.value = []
  teachers.value = []
  courses.value = []
  ctx.value = null
  creditCourse.value = null
  candidates.value = []
  candidateVersion++
  contextVersion++
  if (debounce) globalThis.clearTimeout(debounce)
  fieldError.value = ''
  duplicateError.value = ''
  contextError.value = ''
  contextBusy.value = false
  pendingId.value = ''
}
function forget() {
  clear()
  Object.assign(draft, applicationDraft())
  // 登录续接只恢复入口标识。重提的事实、姓名、说明与选票均须按新会话重新读取或填写。
  restoreSource()
  tracked.value = null
  baseline = null
  creditBase = null
  restoreChanges = undefined
  reloadedParent = false
  stale.value = false
}
async function read(active: () => boolean) {
  if (!routeValid.value) throw new Error('申请入口无效，请从学习平台重新进入。')
  if (!canApply.value || confirmed.value) return
  if (pending.value) {
    recoverCommand(pending.value)
    return
  }
  if (parent.value && !reloadedParent) {
    const a = await getLearningApplication(parent.value)
    if (!active()) return
    if (a.status !== 'rejected' || a.type !== kind.value)
      throw new Error('仅可重新提交本人同类型的已驳回申请。')
    Object.assign(draft, resubmissionDraft(a))
    if (a.type === 'course_credit') restoreChanges = a.facts.changes
    if (a.type === 'offering') {
      lockedOffering.value = a.facts.offering_id || ''
      fixedTeacher.value = draft.teacher_id
      fixedCourse.value = draft.course_id
    }
    reloadedParent = true
  }
  if (kind.value === 'course_credit') {
    await loadCredit(active)
  } else if (kind.value === 'offering') {
    if (lockedOffering.value) {
      await loadContext(active)
      return
    }
    const [ts, cs] = await Promise.all([
      collectLearningPages((cursor) => listTeachers({ limit: 100, cursor }), active),
      collectLearningPages((cursor) => listCourses({ limit: 100, cursor }), active),
    ])
    if (!active()) return
    teachers.value = ts
    courses.value = cs
    await loadContext(active)
  } else {
    if (kind.value === 'teacher') {
      const all = await collectLearningPages(listLearningColleges, active)
      if (!active()) return
      colleges.value = all
    }
    await lookup(active)
  }
}
async function loadCredit(active: () => boolean, acknowledge = false) {
  if (!resourceId(draft.course_id)) throw new Error('缺少原课程，请从课程详情进入。')
  const c = await getCourse(draft.course_id)
  if (!active()) return
  creditCourse.value = c
  if (creditBase && creditBase.version !== c.version && !acknowledge) {
    stale.value = true
    return
  }
  if (!creditBase || acknowledge) {
    // 只搬回学生实际修改过的项，刷新时不能用旧表单覆盖他人刚更新的值。
    if (creditBase) {
      if (draft.credits === String(creditBase.credits ?? ''))
        draft.credits = String(c.credits ?? '')
      if ((draft.credit_category || null) === creditBase.credit_category)
        draft.credit_category = c.credit_category || ''
    } else {
      const changes = restoreChanges || {}
      draft.credits = String(('credits' in changes ? changes.credits : c.credits) ?? '')
      draft.credit_category =
        ('credit_category' in changes ? changes.credit_category : c.credit_category) || ''
    }
    if (c.type !== 'general_elective') draft.credit_category = ''
    restoreChanges = undefined
  }
  creditBase = c
  stale.value = false
}
async function refreshCredit() {
  try {
    await loadCredit(page.ticket(), true)
    fieldError.value = ''
  } catch (error) {
    page.fail(error)
  }
}
function setCourseType(value: string) {
  draft.type = value
  if (value !== 'general_elective') draft.credit_category = ''
}
function setCategory(value: string) {
  draft.credit_category = value as CreditCategory | ''
}
async function lookup(active: () => boolean) {
  const v = ++candidateVersion,
    name = draft.name.trim()
  candidates.value = []
  duplicateError.value = ''
  if (
    !name ||
    Array.from(name).length > 100 ||
    (kind.value !== 'teacher' && kind.value !== 'course')
  )
    return
  try {
    if (kind.value === 'teacher') {
      const rows = await collectLearningPages(
        (cursor) => listTeachers({ name, cursor, limit: 100 }),
        active,
      )
      if (active() && v === candidateVersion)
        candidates.value = rows.map((t) => ({ id: t.id, name: t.name, label: t.college_name }))
    } else {
      const rows = await collectLearningPages(
        (cursor) => listCourses({ name, cursor, limit: 100 }),
        active,
      )
      if (active() && v === candidateVersion)
        candidates.value = rows.map((c) => ({ id: c.id, name: c.name, label: courseTypes[c.type] }))
    }
  } catch (e) {
    if (active() && v === candidateVersion) duplicateError.value = resourceFailure(e)
  }
}
watch(
  () => draft.name,
  () => {
    candidateVersion++
    candidates.value = []
    duplicateError.value = ''
    if (debounce) globalThis.clearTimeout(debounce)
    if (!ready.value || !canApply.value) return
    const active = page.ticket()
    debounce = globalThis.setTimeout(() => {
      if (active()) void lookup(active)
    }, 250)
  },
)
async function loadContext(active: () => boolean, ack = false) {
  const v = ++contextVersion
  ctx.value = null
  contextBusy.value = false
  contextError.value = ''
  pendingId.value = ''
  if (!lockedOffering.value && (!draft.teacher_id || !draft.course_id)) return
  contextBusy.value = true
  try {
    const result = await getOfferingContext(
      draft.teacher_id,
      draft.course_id,
      lockedOffering.value || undefined,
    )
    if (!active() || v !== contextVersion) return
    draft.teacher_id = result.teacher.id
    draft.course_id = result.course.id
    const next = {
      teacher: result.teacher.id,
      course: result.course.id,
      version: result.offering?.version ?? 0,
      voteVersion: result.offering?.my_style_version ?? 0,
    }
    if (ack || !baseline) {
      baseline = next
      stale.value = false
    } else if (
      baseline.teacher === next.teacher &&
      baseline.course === next.course &&
      (baseline.version !== next.version ||
        (draft.vote && baseline.voteVersion !== next.voteVersion))
    )
      stale.value = true
    else if (!draft.vote && baseline.version === next.version) baseline = next
    ctx.value = result
    pendingId.value = result.my_pending_application_id ?? ''
  } catch (e) {
    if (active() && v === contextVersion) contextError.value = resourceFailure(e)
  } finally {
    if (active() && v === contextVersion) contextBusy.value = false
  }
}
function choose(side: 'teacher_id' | 'course_id', id: string) {
  if (
    lockedOffering.value ||
    (side === 'teacher_id' ? fixedTeacher.value : fixedCourse.value) ||
    draft[side] === id ||
    pending.value
  )
    return
  draft[side] = id
  Object.assign(draft, {
    regular: '',
    exam: '',
    paper: '',
    lab: '',
    classroom_weeks: '',
    lab_weeks: '',
    vote: '',
    note: '',
  })
  baseline = null
  stale.value = false
  fieldError.value = ''
  return loadContext(page.ticket())
}
function pickVote(key: TeachingStyle) {
  draft.vote = draft.vote === key ? '' : key
}
function refreshContext() {
  draft.vote = ''
  fieldError.value = ''
  return loadContext(page.ticket(), true)
}
function showField(field: string, message: string) {
  fieldError.value = message
  focusField.value = ''
  void nextTick(() => {
    focusField.value = field
    uni.pageScrollTo({ selector: '#field-' + field, duration: 160 })
  })
}
async function send() {
  if (!ready.value || !canApply.value || pending.value?.sending || confirmed.value) return
  const active = page.ticket(),
    scope = commandScope.value
  let cmd = pending.value
  if (!cmd) {
    if (stale.value) return
    try {
      const body = applicationInput(kind.value, draft, ctx.value, parent.value, creditBase)
      cmd = { version: '2.2', key: resourceCommandKey(), body, draft: { ...draft }, sending: false }
      commandStore.commands[scope] = cmd
    } catch (e) {
      showField(
        e instanceof DraftError ? e.field : 'facts',
        e instanceof Error ? e.message : '请检查表单。',
      )
      return
    }
  }
  // 保留同一个响应式命令，重新进入的表单也能看到在旧页面发起的请求结果。
  const sent = commandStore.commands[scope]
  tracked.value = sent
  sent.sending = true
  fieldError.value = ''
  try {
    const a = await submitLearningApplication(toRaw(sent.body), sent.key, sent.version || 'legacy')
    if (commandStore.commands[scope]?.key !== sent.key) return
    sent.result = a
    delete commandStore.commands[scope]
    if (active())
      notice.value =
        a.status === 'pending' ? '已提交，等待审核。' : '本次提交已确认，审核结果已更新。'
  } catch (e) {
    if (commandStore.commands[scope]?.key !== sent.key) return
    sent.sending = false
    if (
      e instanceof RequestError &&
      e.statusCode >= 400 &&
      e.statusCode < 500 &&
      ![408, 429].includes(e.statusCode)
    ) {
      delete commandStore.commands[scope]
      sent.failure = e
    } else if (active()) fieldError.value = '提交结果尚未确认，请使用原请求核实。'
  }
}
watch(
  () => tracked.value?.failure,
  async (e) => {
    if (!e || !page.ticket()()) return
    if (e.statusCode === 401 || e.statusCode === 403) {
      page.fail(e)
      return
    }
    // 重建页面时可能仅恢复了原请求；明确失败后重新取得选项，再供用户纠正。
    const previous = tracked.value
    if (
      (kind.value === 'offering' && !ctx.value) ||
      (kind.value === 'course_credit' && !creditCourse.value) ||
      (kind.value === 'teacher' && !colleges.value.length)
    )
      await page.reload()
    if (tracked.value !== previous || !page.ticket()()) return
    if (e.statusCode === 409) {
      const d = e.details
      if (
        isCatalogApplication.value &&
        d &&
        typeof d === 'object' &&
        'reason' in d &&
        d.reason === 'unsafe_text'
      ) {
        showField('name', '名称未通过内容检查，请修改后重新提交。')
        return
      }
      const aid = d && typeof d === 'object' && 'application_id' in d ? d.application_id : null
      if (resourceId(aid)) pendingId.value = aid
      else if (kind.value === 'offering' || kind.value === 'course_credit') stale.value = true
      fieldError.value = '提交依据已变化，请核对待审申请后重新确认。'
    } else fieldError.value = resourceFailure(e)
  },
  { flush: 'sync' },
)
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :busy="busy"
      :gate="gate"
      :error="error"
      :notice="notice"
      @retry="page.reload()"
    />
    <view v-if="ready" class="learning-stack">
      <view v-if="kind === 'offering'" class="learning-card">
        <text class="learning-title">补充课程信息</text>
        <text class="learning-meta">{{
          parent ? '根据驳回原因修改后重新送审。' : '学生提交后，由运营核对并发布。'
        }}</text>
      </view>
      <template v-if="confirmed"
        ><view class="learning-card"
          ><text class="learning-heading">{{
            confirmed.status === 'pending'
              ? '已提交，等待审核'
              : applicationStates[confirmed.status]
          }}</text
          ><text v-if="confirmed.vote_choice" class="learning-meta">{{
            applicationVoteStates[confirmed.vote_state]
          }}</text
          ><navigator
            id="view-receipt"
            class="learning-primary"
            :url="learningLink('application', { id: confirmed.id })"
            >查看课程信息补充详情</navigator
          ></view
        ></template
      >
      <view v-else-if="!canApply" class="learning-empty"
        ><text>当前账号可查看目录和本人结果，暂不能提交申请。</text></view
      >
      <view v-else-if="pending" class="learning-card"
        ><text class="learning-heading">{{ pending.sending ? '正在提交' : '核实上次提交' }}</text
        ><text class="learning-meta"
          >{{ applicationKinds[pending.body.type] }} ·
          {{ pending.body.facts.name || '任课信息' }}</text
        ><text>网络中断时可用原请求核实结果。</text
        ><button
          id="retry-submission"
          class="learning-primary"
          :disabled="pending.sending"
          :loading="isPageActionPending('application-retry')"
          @click="runPageAction(send, 'application-retry')"
        >
          核实本次提交
        </button></view
      >
      <template v-else>
        <text v-if="kind !== 'offering' && parent" class="learning-meta"
          >根据驳回原因修改后重新送审。</text
        >
        <view v-if="kind === 'course_credit' && creditCourse" class="learning-card form-fields">
          <text class="learning-heading">{{ creditCourse.name }}</text
          ><text class="learning-meta">{{ courseTypes[creditCourse.type] }}</text>
          <text
            >当前学分 ·
            {{ creditCourse.credits == null ? '待补充' : creditCourse.credits + '分' }}</text
          >
          <text v-if="creditCourse.type === 'general_elective'"
            >当前学分类别 ·
            {{
              creditCourse.credit_category
                ? creditCategories[creditCourse.credit_category]
                : '待补充'
            }}</text
          >
          <text class="learning-meta"
            >至少修改一项。清空已登记的字段会申请删除该值，审核通过后生效。</text
          >
          <button
            v-if="stale"
            id="refresh-credit"
            class="ui-button"
            :loading="isPageActionPending('credit-refresh')"
            @click="runPageAction(refreshCredit, 'credit-refresh')"
          >
            确认采用最新课程信息
          </button>
        </view>
        <view
          v-if="isCatalogApplication || (kind === 'course_credit' && creditCourse)"
          class="learning-card form-fields learning-catalog-form"
        >
          <text v-if="isCreditApplication" class="learning-heading">申请修改</text>
          <template v-if="isCatalogApplication">
            <label id="field-name"
              ><view class="learning-catalog-label"
                ><text>{{ kind === 'teacher' ? '教师姓名' : '课程名称' }}</text
                ><text class="learning-meta">必填</text></view
              ><input
                id="application-name"
                v-model="draft.name"
                class="ui-input"
                :maxlength="100"
                :focus="focusField === 'name'"
                :placeholder="kind === 'teacher' ? '输入教师全名' : '输入课程全称'"
            /></label>
            <view v-if="candidates.length" class="learning-catalog-candidates">
              <text class="learning-row-title">已收录同名条目</text>
              <text class="learning-meta">先打开核对。确为不同对象时，可继续申请。</text>
              <view class="learning-rows"
                ><LearningRow
                  v-for="c in candidates"
                  :key="c.id"
                  :title="c.name"
                  :subtitle="c.label"
                  :url="learningLink(kind === 'teacher' ? 'teacher' : 'course', { id: c.id })"
              /></view>
            </view>
            <template v-if="duplicateError"
              ><AppNotice :message="duplicateError" kind="error" /><button
                class="ui-button"
                :loading="isPageActionPending('lookup-name')"
                @click="runPageAction(() => lookup(page.ticket()), 'lookup-name')"
              >
                重查同名条目
              </button></template
            >
            <view
              v-if="kind === 'teacher'"
              id="field-college"
              class="learning-catalog-select"
              :class="{ 'has-selection': !!draft.college_id }"
            >
              <view class="learning-catalog-label"
                ><text>所属学院</text><text class="learning-meta">必填</text></view
              >
              <LearningPicker
                label="所属学院"
                hide-label
                :primary="selectedCatalogOptions.college"
                :value="draft.college_id"
                :options="collegeOptions"
                @change="draft.college_id = $event"
              />
              <text class="learning-meta">找不到所属学院时，请联系运营补录。</text>
            </view>
          </template>
          <template v-if="kind !== 'teacher'">
            <view :class="{ 'learning-catalog-pair': kind === 'course' || showCreditCategory }">
              <view v-if="kind === 'course'" id="field-course-type" class="learning-catalog-select">
                <view class="learning-catalog-label"
                  ><text>课程类型</text><text class="learning-meta">必填</text></view
                >
                <LearningPicker
                  label="课程类型"
                  hide-label
                  :primary="selectedCatalogOptions.type"
                  :value="draft.type"
                  :options="typeOptions"
                  @change="setCourseType"
                />
              </view>
              <view id="field-credits" class="learning-catalog-select">
                <view class="learning-catalog-label"
                  ><text>学分</text><text class="learning-meta">选填</text></view
                >
                <LearningPicker
                  label="学分"
                  hide-label
                  :primary="selectedCatalogOptions.credits"
                  :value="draft.credits"
                  :options="courseCreditOptions"
                  @change="draft.credits = $event"
                />
              </view>
              <view
                v-if="showCreditCategory"
                class="learning-catalog-select"
                :class="{ 'learning-catalog-wide': kind === 'course' }"
              >
                <view class="learning-catalog-label">
                  <text>{{ kind === 'course' ? '通选课学分类别' : '学分类别' }}</text>
                  <text class="learning-meta">选填</text>
                </view>
                <LearningPicker
                  label="通选课学分类别"
                  hide-label
                  :primary="selectedCatalogOptions.category"
                  :value="draft.credit_category"
                  :options="categoryOptions"
                  @change="setCategory"
                />
              </view>
            </view>
          </template>
        </view>
        <template v-if="kind === 'offering'"
          ><view id="field-pair" class="learning-card form-fields"
            ><text class="learning-heading">{{
              lockedOffering ? '补充教学信息' : '选择任课关系'
            }}</text>
            <view id="choose-teacher" class="learning-target">
              <text>开课教师</text>
              <view
                v-if="lockedOffering || fixedTeacher"
                class="learning-target learning-target-readonly"
              >
                <text class="learning-row-title">{{
                  selectedTeacher?.name || '正在核对教师'
                }}</text>
                <text class="learning-meta">{{ selectedTeacher?.college_name }}</text>
              </view>
              <LearningPicker
                v-else
                label="开课教师"
                :value="draft.teacher_id"
                :options="teacherOptions"
                :primary="selectedTeacher?.name || '请选择教师'"
                :secondary="selectedTeacher?.college_name"
                @change="choose('teacher_id', $event)"
              />
              <navigator
                v-if="!lockedOffering && !fixedTeacher"
                class="ui-link"
                :url="learningLink('application-form', { type: 'teacher' })"
                >找不到教师？新增教师</navigator
              >
            </view>
            <view id="choose-course" class="learning-target">
              <text>所属课程</text>
              <view
                v-if="lockedOffering || fixedCourse"
                class="learning-target learning-target-readonly"
              >
                <text class="learning-row-title">{{ selectedCourse?.name || '正在核对课程' }}</text>
                <text v-if="selectedCourse" class="learning-meta"
                  >{{ courseTypes[selectedCourse.type] }} · {{ creditLabel(selectedCourse) }}</text
                >
              </view>
              <LearningPicker
                v-else
                label="所属课程"
                :value="draft.course_id"
                :options="courseOptions"
                :primary="selectedCourse?.name || '请选择课程'"
                :secondary="
                  selectedCourse
                    ? courseTypes[selectedCourse.type] + ' · ' + creditLabel(selectedCourse)
                    : ''
                "
                @change="choose('course_id', $event)"
              />
              <navigator
                v-if="!lockedOffering && !fixedCourse"
                class="ui-link"
                :url="learningLink('application-form', { type: 'course' })"
                >找不到课程？新增课程</navigator
              >
            </view></view
          >
          <text v-if="contextBusy" class="ui-state">正在核对任课关系…</text>
          <AppNotice :message="contextError" kind="error" />
          <AutomaticRead
            scope="context"
            :enabled="!!(contextError && !stale)"
            :busy="!!(contextBusy || !!pending)"
            @read="loadContext(page.ticket())"
          /><button
            v-if="stale"
            id="refresh-context"
            class="ui-button"
            :loading="isPageActionPending('refresh-offering-context')"
            @click="runPageAction(refreshContext, 'refresh-offering-context')"
          >
            确认变更并重新选择投票
          </button>
          <text v-if="stale" class="ui-state"
            >任课信息或本人的票已变化，请重新核对。重新确认时可再次选择是否投票。</text
          >
          <navigator
            v-if="pendingId"
            class="learning-primary"
            :url="learningLink('application', { id: pendingId })"
            >查看已有的待审核申请</navigator
          >
          <template v-if="!pendingId && ctx && !stale">
            <view v-if="!ctx.can_apply" class="learning-empty">这组任课关系当前不可申请。</view>
            <view v-else-if="complete && offering" class="learning-card"
              ><text>教学信息已齐全，可进入课程详情查看或投票。</text
              ><navigator
                class="ui-link"
                :url="
                  learningLink('course', {
                    id: draft.course_id,
                    offering_id: offering.id,
                    teacher_id: draft.teacher_id,
                    exact: '1',
                  })
                "
                >查看课程详情</navigator
              ></view
            >
            <template v-else>
              <view id="field-facts" class="learning-card form-fields"
                ><text class="learning-tag">{{
                  offering ? '已有开课 · 补齐信息' : '尚无开课 · 新增关系'
                }}</text
                ><text class="learning-heading">教学安排</text>
                <text class="learning-meta">{{
                  offering ? '至少填写一项当前缺失的信息。' : '可只申报任课关系，未知信息可留空。'
                }}</text>
                <text class="learning-subheading">计分占比（%）</text>
                <view class="application-grid"
                  ><label v-for="k in gradingKeys" :id="'field-' + k" :key="k"
                    >{{ gradingLabels[k]
                    }}<text v-if="offering?.grading">{{ offering.grading[k] }}%</text
                    ><input
                      v-else
                      :id="'grade-' + k"
                      v-model="draft[k]"
                      class="ui-input"
                      type="number"
                      :focus="focusField === k"
                      placeholder="%" /></label
                ></view>
                <text v-if="!offering?.grading" class="learning-meta"
                  >已填合计 {{ sum }}%。四项填齐且合计 100%，未知时整组留空。</text
                >
                <label id="field-classroom_weeks"
                  >课室周数<text v-if="offering?.classroom_weeks != null"
                    >{{ offering.classroom_weeks }} 周 · 已登记</text
                  ><input
                    v-else
                    id="classroom-weeks"
                    v-model="draft.classroom_weeks"
                    class="ui-input"
                    type="number"
                    :focus="focusField === 'classroom_weeks'"
                    placeholder="选填"
                /></label>
                <label id="field-lab_weeks"
                  >实验周数<text v-if="offering?.lab_weeks != null"
                    >{{ offering.lab_weeks === 0 ? '0 周 · 无实验' : offering.lab_weeks + ' 周' }} ·
                    已登记</text
                  ><input
                    v-else
                    id="lab-weeks"
                    v-model="draft.lab_weeks"
                    class="ui-input"
                    type="number"
                    :focus="focusField === 'lab_weeks'"
                    placeholder="无实验填 0，未知留空" /></label
              ></view>
              <view class="learning-card"
                ><text class="learning-heading">我的上课风格投票（选填）</text
                ><text class="learning-meta"
                  >{{
                    offering ? '提交即投票，计分和周数审核后展示。' : '开课获批后计票。'
                  }}不选择将保留现有票。</text
                >
                <view class="learning-chips"
                  ><button
                    v-for="(name, key) in teachingStyles"
                    :id="'apply-vote-' + key"
                    :key="key"
                    :aria-pressed="draft.vote === key"
                    :class="{ 'is-active': draft.vote === key }"
                    :loading="isPageActionPending('select-application-vote-' + key)"
                    @click="runPageAction(() => pickVote(key), 'select-application-vote-' + key)"
                  >
                    {{ name }}
                  </button></view
                ></view
              ></template
            ></template
          ></template
        >
        <template v-if="showSubmit"
          ><view
            id="field-note"
            class="learning-card form-fields"
            :class="{ 'learning-catalog-form': kind !== 'offering' }"
            ><label
              ><view v-if="kind !== 'offering'" class="learning-catalog-label"
                ><text>核对说明</text><text class="learning-meta">选填</text></view
              ><template v-else>核对说明（选填）</template
              ><textarea
                id="application-note"
                v-model="draft.note"
                class="ui-input"
                :maxlength="200"
                :focus="focusField === 'note'"
                :placeholder="
                  kind === 'teacher'
                    ? '可填写教师姓名和学院的核对依据'
                    : kind !== 'offering'
                      ? '可填写课程名称或学分的核对依据'
                      : '例如，注明课表上的教师和课程名称'
                "
              /></label
            ><text class="learning-meta">仅本人和审核人员可查看，最多 200 字。</text></view
          >
          <text v-if="isCatalogApplication" class="learning-meta learning-catalog-publish"
            >审核通过后将收录到{{ kind === 'teacher' ? '教师名录' : '课程目录' }}。</text
          >
          <text v-if="isCreditApplication" class="learning-meta learning-catalog-publish"
            >审核通过后将更新课程目录。</text
          >
          <button
            id="submit-application"
            class="learning-primary"
            :disabled="busy"
            :loading="isPageActionPending('submit-learning-application')"
            @click="runPageAction(send, 'submit-learning-application')"
          >
            提交审核
          </button></template
        >
      </template>
      <AppNotice :message="fieldError" kind="error" /><text v-if="fieldError" class="ui-state">{{
        fieldError
      }}</text>
      <navigator
        class="ui-link"
        :class="{ 'learning-catalog-requests': kind !== 'offering' }"
        :url="learningLink('applications')"
        >查看我补充的课程信息</navigator
      >
    </view></AppPage
  >
</template>
<style scoped>
.form-fields {
  gap: 12px;
}
.form-fields label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-weight: 620;
  font-size: 14px;
}
.form-fields input,
.form-fields textarea {
  box-sizing: border-box;
  width: 100%;
  font-weight: 400;
}
.form-fields textarea {
  min-height: 70px;
  height: 80px;
}
.application-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.application-grid label {
  font-size: 12px;
}
.application-grid input {
  padding: 4px;
}
.form-fields label > text {
  color: var(--learn-sub);
  font-size: 13px;
}
</style>

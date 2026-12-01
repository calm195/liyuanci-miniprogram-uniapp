<script setup lang="ts">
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
  getLearningApplication,
  submitLearningApplication,
} from '@/api/learning'
import { useLearningScreen } from '@/composables/use-learning-screen'
import {
  useLearningApplicationCommands,
  type SubmissionCommand,
} from '@/stores/learning-applications'
import {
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
const draft = reactive(applicationDraft()),
  colleges = ref<CatalogItem[]>([]),
  teachers = ref<Teacher[]>([]),
  courses = ref<Course[]>([])
const ctx = ref<OfferingContext | null>(null)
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
  ...courses.value.map((c) => option(c.id, c.name + ' · ' + courseTypes[c.type])),
])
const typeOptions = [
  option('', '请选择课程类型'),
  ...Object.entries(courseTypes).map(([k, v]) => option(k, v)),
]
onLoad((q) => {
  if (q?.type !== 'teacher' && q?.type !== 'course' && q?.type !== 'offering') return
  kind.value = q.type
  parent.value = typeof q.resubmits_id === 'string' ? q.resubmits_id : ''
  draft.teacher_id = typeof q.teacher_id === 'string' ? q.teacher_id : ''
  draft.course_id = typeof q.course_id === 'string' ? q.course_id : ''
  draft.name = typeof q.name === 'string' ? q.name : ''
  if ([parent.value, draft.teacher_id, draft.course_id].some((id) => id && !resourceId(id))) return
  commandScope.value = JSON.stringify([kind.value, parent.value, draft.teacher_id, draft.course_id])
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
const showSubmit = computed(
  () =>
    kind.value !== 'offering' ||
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
  parent.value = ''
  tracked.value = null
  baseline = null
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
    reloadedParent = true
  }
  if (kind.value === 'offering') {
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
async function lookup(active: () => boolean) {
  const v = ++candidateVersion,
    name = draft.name.trim()
  candidates.value = []
  duplicateError.value = ''
  if (!name || Array.from(name).length > 100 || kind.value === 'offering') return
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
  if (!draft.teacher_id || !draft.course_id) return
  contextBusy.value = true
  try {
    const result = await getOfferingContext(draft.teacher_id, draft.course_id)
    if (!active() || v !== contextVersion) return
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
  if (draft[side] === id || pending.value) return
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
      const body = applicationInput(kind.value, draft, ctx.value, parent.value)
      cmd = { key: resourceCommandKey(), body, draft: { ...draft }, sending: false }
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
    const a = await submitLearningApplication(toRaw(sent.body), sent.key)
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
      (kind.value === 'teacher' && !colleges.value.length)
    )
      await page.reload()
    if (tracked.value !== previous || !page.ticket()()) return
    if (e.statusCode === 409) {
      const d = e.details
      const aid = d && typeof d === 'object' && 'application_id' in d ? d.application_id : null
      if (resourceId(aid)) pendingId.value = aid
      else if (kind.value === 'offering') stale.value = true
      fieldError.value = '提交依据已变化，请核对待审申请或刷新后重新确认。'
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
      <view class="learning-card"
        ><text class="learning-title">{{
          kind === 'offering' ? '任课信息申请' : applicationKinds[kind]
        }}</text
        ><text class="learning-meta">{{
          parent ? '根据驳回原因修改后重新送审。' : '学生提交后，由运营核对并发布。'
        }}</text></view
      >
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
            >查看本次申请</navigator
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
        <template v-if="kind !== 'offering'">
          <view class="learning-card form-fields"
            ><text class="learning-heading">{{
              kind === 'teacher' ? '教师信息' : '课程信息'
            }}</text>
            <label id="field-name"
              >{{ kind === 'teacher' ? '教师姓名' : '课程名称'
              }}<input
                id="application-name"
                v-model="draft.name"
                class="ui-input"
                :maxlength="100"
                :focus="focusField === 'name'"
                placeholder="请输入完整名称"
            /></label>
            <text v-if="candidates.length" class="learning-meta"
              >已收录同名条目。可点开核对，确为不同对象时可继续申请。</text
            >
            <view v-if="candidates.length" class="learning-rows"
              ><LearningRow
                v-for="c in candidates"
                :key="c.id"
                :title="c.name"
                :subtitle="c.label"
                :url="learningLink(kind === 'teacher' ? 'teacher' : 'course', { id: c.id })"
            /></view>
            <template v-if="duplicateError"
              ><AppNotice :message="duplicateError" kind="error" /><button
                class="ui-button"
                :loading="isPageActionPending('lookup-name')"
                @click="runPageAction(() => lookup(page.ticket()), 'lookup-name')"
              >
                重查同名条目
              </button></template
            >
            <view v-if="kind === 'teacher'" id="field-college"
              ><LearningPicker
                label="所属学院"
                :value="draft.college_id"
                :options="collegeOptions"
                @change="draft.college_id = $event"
              /><text class="learning-meta">缺少所需学院时，请联系运营补录后再提交。</text></view
            >
            <view v-else id="field-course-type"
              ><LearningPicker
                label="课程类型"
                :value="draft.type"
                :options="typeOptions"
                @change="draft.type = $event" /></view
          ></view>
        </template>
        <template v-else
          ><view id="field-pair" class="learning-card form-fields"
            ><text class="learning-heading">选择任课关系</text>
            <view id="choose-teacher"
              ><LearningPicker
                label="开课教师"
                :value="draft.teacher_id"
                :options="teacherOptions"
                @change="choose('teacher_id', $event)"
            /></view>
            <view id="choose-course"
              ><LearningPicker
                label="所属课程"
                :value="draft.course_id"
                :options="courseOptions"
                @change="choose('course_id', $event)"
            /></view>
            <view class="learning-actions"
              ><navigator
                class="ui-link"
                :url="learningLink('application-form', { type: 'teacher' })"
                >找不到教师？新增教师</navigator
              ><navigator
                class="ui-link"
                :url="learningLink('application-form', { type: 'course' })"
                >找不到课程？新增课程</navigator
              ></view
            ><text class="learning-meta">缺少的教师或课程须先收录，再申请任课关系。</text></view
          >
          <text v-if="contextBusy" class="ui-state">正在核对任课关系…</text>
          <AppNotice :message="contextError" kind="error" />
          <button
            v-if="contextError || stale"
            id="refresh-context"
            class="ui-button"
            :loading="isPageActionPending('refresh-offering-context')"
            @click="runPageAction(refreshContext, 'refresh-offering-context')"
          >
            刷新并重新核对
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
          ><view id="field-note" class="learning-card form-fields"
            ><label
              >核对说明（选填）<textarea
                id="application-note"
                v-model="draft.note"
                class="ui-input"
                :maxlength="200"
                :focus="focusField === 'note'"
                placeholder="例如，注明课表上的教师和课程名称"
              /></label
            ><text class="learning-meta">仅本人和审核人员可查看，最多 200 字。</text></view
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
      <navigator class="ui-link" :url="learningLink('applications')">查看我的申请</navigator>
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

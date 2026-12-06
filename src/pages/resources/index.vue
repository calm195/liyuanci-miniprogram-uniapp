<script setup lang="ts">
import { computed, ref } from 'vue'
import AppPage from '@/components/AppPage.vue'
import LearningHero from '@/components/LearningHero.vue'
import LearningRow from '@/components/LearningRow.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import LearningSearch from '@/components/LearningSearch.vue'
import LearningMaterials from '@/components/LearningMaterials.vue'
import LearningPicker from '@/components/LearningPicker.vue'
import ResourceContribution from '@/components/ResourceContribution.vue'
import { listCourses, listEntries, getCourse } from '@/api/learning'
import { listResourceCategories, listResources } from '@/api/resources'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { useLearningList } from '@/composables/use-learning-list'
import {
  creditLabel,
  creditCategories,
  selectableCreditOptions,
  courseTypes,
  materialKinds,
  topicNames,
} from '@/types/learning'
import type {
  CreditCategory,
  Course,
  CourseType,
  LearningEntry,
  Offering,
  MaterialKind,
} from '@/types/learning'
import type { ResourceCategory } from '@/types/resource'
import { collectLearningPages, learningLink } from '@/utils/learning'
import { normalizeResourceText } from '@/utils/resource-schema'
import { RequestError } from '@/utils/request'
const tab = ref<'learn' | 'plaza'>('learn')
const courseType = ref<CourseType | ''>(''),
  courseCategory = ref<CreditCategory | ''>(''),
  selectedCredits = ref(''),
  courseDraft = ref(''),
  courseQuery = ref('')
const keyword = ref(''),
  submittedKeyword = ref(''),
  category = ref(''),
  zone = ref(''),
  courseID = ref(''),
  scope = ref(''),
  kind = ref<MaterialKind | ''>('')
const entries = ref<LearningEntry[]>([]),
  categories = ref<ResourceCategory[]>([]),
  allCourses = ref<Course[]>([]),
  offerings = ref<Offering[]>([]),
  contribution = ref(false)
const courses = useLearningList((cursor) =>
  listCourses({
    limit: 20,
    cursor,
    type: courseType.value || undefined,
    credit_category: courseCategory.value || undefined,
    credits: selectedCredits.value ? Number(selectedCredits.value) : undefined,
    q: courseQuery.value || undefined,
  }),
)
const results = useLearningList((cursor) =>
  listResources({
    limit: 20,
    cursor,
    q: submittedKeyword.value || undefined,
    category_id: category.value || undefined,
    entry_id: zone.value || undefined,
    course_id: courseID.value || undefined,
    scope: scope.value === 'common' ? 'common' : undefined,
    offering_id: scope.value && scope.value !== 'common' ? scope.value : undefined,
    kind: kind.value || undefined,
  }),
)
const page = useLearningScreen(read, clear, forget)
const { ready, busy, error, gate, notice, user, canApply } = page
const visible = computed(() => ready.value && user.validated)
const quickEntries = computed(() => entries.value.filter((e) => e.entry_type === 'quick'))
const groups = computed(() =>
  Object.entries(topicNames)
    .filter(([group]) => entries.value.some((e) => e.group === group))
    .map(([key, name]) => ({ key, name })),
)
const permittedCategories = computed(() => {
  const mapping = quickEntries.value.find((e) => e.id === zone.value)
  return mapping
    ? categories.value.filter((c) => mapping.category_ids.includes(c.id))
    : categories.value
})
const isCourse = computed(
  () => categories.value.find((c) => c.id === category.value)?.is_course === true,
)
const courseOptions = computed(() => [
  { value: '', name: '全部课程' },
  ...allCourses.value.map((c) => ({ value: c.id, name: c.name })),
])
const scopeOptions = computed(() => [
  { value: '', name: '全部归属' },
  { value: 'common', name: '仅课程通用' },
  ...offerings.value.map((o) => ({ value: o.id, name: `${o.teacher_name} · ${o.college_name}` })),
])
const kindOptions = [
  { value: '', name: '全部用途' },
  ...Object.entries(materialKinds).map(([value, name]) => ({ value, name })),
]
function clear() {
  entries.value = []
  categories.value = []
  allCourses.value = []
  offerings.value = []
  contribution.value = false
  courses.clear()
  results.clear()
}
function clearCourse() {
  courseID.value = ''
  scope.value = ''
  kind.value = ''
}
function forget() {
  tab.value = 'learn'
  courseType.value = ''
  courseCategory.value = ''
  selectedCredits.value = ''
  courseQuery.value = ''
  courseDraft.value = ''
  keyword.value = ''
  submittedKeyword.value = ''
  category.value = ''
  zone.value = ''
  clearCourse()
  courses.reset()
  results.reset()
}
async function read(active: () => boolean) {
  const catalog = await collectLearningPages((cursor) => listEntries({ cursor, limit: 50 }), active)
  if (!active()) return
  entries.value = catalog
  if (tab.value === 'learn') {
    await courses.read(active)
    return
  }
  const cats = await collectLearningPages(
    (cursor) => listResourceCategories({ cursor, limit: 100 }),
    active,
  )
  if (!active()) return
  categories.value = cats
  if (zone.value && !quickEntries.value.some((e) => e.id === zone.value)) {
    zone.value = ''
    results.reset()
  }
  if (category.value && !permittedCategories.value.some((c) => c.id === category.value)) {
    category.value = ''
    clearCourse()
    results.reset()
  }
  if (isCourse.value) {
    const options = await collectLearningPages(
      (cursor) => listCourses({ cursor, limit: 50 }),
      active,
    )
    if (!active()) return
    allCourses.value = options
    if (courseID.value && !options.some((c) => c.id === courseID.value)) {
      clearCourse()
      results.reset()
    }
    if (courseID.value) {
      const course = await getCourse(courseID.value)
      if (!active()) return
      offerings.value = course.offerings
      if (
        scope.value &&
        scope.value !== 'common' &&
        !course.offerings.some((o) => o.id === scope.value)
      ) {
        scope.value = ''
        results.reset()
      }
    } else offerings.value = []
  }
  await results.read(active)
}
function switchTab(value: 'learn' | 'plaza') {
  if (tab.value === value) return
  tab.value = value
  contribution.value = false
  // 切换即时完成，列表用页面代次独立刷新，已显示的投稿入口可立即操作。
  void page.reload(true)
}
const courseTypeOptions = [
  { value: '', name: '全部课程类型' },
  ...Object.entries(courseTypes).map(([value, name]) => ({ value, name })),
]
const categoryOptions = [
  { value: '', name: '全部类别' },
  ...Object.entries(creditCategories).map(([value, name]) => ({ value, name })),
]
const creditOptions = [{ value: '', name: '不限学分' }, ...selectableCreditOptions]
function changeType(value: string) {
  courseType.value = value as CourseType | ''
  if (value !== 'general_elective') courseCategory.value = ''
  return searchCourse()
}
function changeCreditCategory(value: string) {
  courseCategory.value = value as CreditCategory | ''
  if (value) courseType.value = 'general_elective'
  return searchCourse()
}
function changeCredits(value: string) {
  selectedCredits.value = value
  return searchCourse()
}
function clearCourseFilters() {
  selectedCredits.value = ''
  courseDraft.value = ''
  return changeType('')
}
function searchCourse() {
  courseQuery.value = courseDraft.value.trim()
  courses.reset()
  return page.reload(true)
}
function clearFilters() {
  category.value = ''
  zone.value = ''
  keyword.value = ''
  clearCourse()
  return search()
}
async function search() {
  try {
    submittedKeyword.value = normalizeResourceText('q', keyword.value) || ''
  } catch (failure) {
    page.fail(failure)
    return
  }
  results.reset()
  return page.reload(true)
}
function changeCategory(value: string) {
  category.value = value
  clearCourse()
  return search()
}
function changeZone(value: string) {
  zone.value = zone.value === value ? '' : value
  category.value = ''
  clearCourse()
  return search()
}
function changeCourse(value: string) {
  courseID.value = value
  scope.value = ''
  return search()
}
function changeScope(value: string) {
  scope.value = value
  return search()
}
function changeKind(value: string) {
  kind.value = value as MaterialKind | ''
  return search()
}
async function more() {
  if (busy.value || !visible.value) return
  const active = page.ticket()
  busy.value = true
  try {
    await (tab.value === 'learn' ? courses : results).more(active)
  } catch (failure) {
    if (active()) {
      if (failure instanceof RequestError && failure.statusCode === 400) {
        ;(tab.value === 'learn' ? courses : results).reset()
        await page.reload(true)
      } else page.fail(failure)
    }
  } finally {
    if (active()) busy.value = false
  }
}
function openContribution() {
  if (visible.value && tab.value === 'plaza') contribution.value = true
}
</script>
<template>
  <AppPage learning tab="resources" title="资料" responsive-padding>
    <view v-if="!gate" class="learning-tabs"
      ><button
        :class="{ 'is-active': tab === 'learn' }"
        :aria-pressed="tab === 'learn'"
        :loading="isPageActionPending('learning-tab')"
        @click="runPageAction(() => switchTab('learn'), 'learning-tab')"
      >
        学习平台</button
      ><button
        :class="{ 'is-active': tab === 'plaza' }"
        :aria-pressed="tab === 'plaza'"
        :loading="isPageActionPending('resource-tab')"
        @click="runPageAction(() => switchTab('plaza'), 'resource-tab')"
      >
        资料广场
      </button></view
    >
    <LearningHero
      v-if="!gate"
      :title="tab === 'learn' ? '学习平台' : '资料广场'"
      :description="
        tab === 'learn'
          ? '查课程、看开课老师，按学习目标找资料。'
          : '搜索标题或简介，也可以从常用分区开始。'
      "
    />
    <LearningPageStatus
      :busy="busy"
      :error="error"
      :gate="gate"
      :notice="notice"
      @retry="page.reload()"
    />
    <view v-if="visible" class="learning-stack">
      <template v-if="tab === 'learn'">
        <view class="learning-grid learning-topic-grid"
          ><navigator
            v-for="group in groups"
            :key="group.key"
            :url="learningLink('topic', { group: group.key })"
            ><text>{{ group.name }}</text
            ><text class="learning-arrow" aria-hidden="true">›</text></navigator
          ></view
        >
        <view class="learning-rows learning-teacher-link"
          ><LearningRow :url="learningLink('teachers')" title="教师名录" />
        </view>
        <view class="learning-filters">
          <LearningSearch v-model="courseDraft" label="搜索课程或教师" @search="searchCourse" />
          <view class="learning-course-pickers">
            <LearningPicker
              label="课程类型"
              hide-label
              :value="courseType"
              :options="courseTypeOptions"
              @change="changeType"
            />
            <LearningPicker
              label="通选课学分类别"
              hide-label
              :value="courseCategory"
              :options="categoryOptions"
              @change="changeCreditCategory"
            />
          </view>
          <view class="learning-course-pickers">
            <LearningPicker
              label="学分"
              hide-label
              :value="selectedCredits"
              :options="creditOptions"
              @change="changeCredits"
            />
            <button
              id="clear-course-filters"
              class="ui-button"
              :loading="isPageActionPending('clear-course-filters')"
              @click="runPageAction(clearCourseFilters, 'clear-course-filters')"
            >
              清空筛选
            </button>
          </view>
        </view>
        <view v-if="courses.rows.value.length" class="learning-rows"
          ><LearningRow
            v-for="c in courses.rows.value"
            :key="c.id"
            :url="learningLink('course', { id: c.id })"
            :title="c.name"
            :subtitle="courseTypes[c.type]"
            :badge="creditLabel(c)"
        /></view>
        <text v-if="!busy && !error && !courses.rows.value.length" class="ui-state"
          >未找到符合条件的课程，可更换或清空筛选。</text
        ><button
          v-if="courses.cursor.value"
          class="ui-button"
          :disabled="busy"
          :loading="isPageActionPending('learning-courses-more')"
          @click="runPageAction(more, 'learning-courses-more')"
        >
          加载更多
        </button>
        <template v-if="canApply">
          <view class="learning-fab-space" aria-hidden="true" />
          <navigator
            id="add-course"
            class="floating-compose learning-fab learning-catalog-fab"
            :url="learningLink('application-form', { type: 'course', name: courseQuery })"
            ><text aria-hidden="true">＋</text><text>新增课程</text></navigator
          >
        </template>
      </template>
      <template v-else>
        <view class="learning-grid"
          ><button
            v-for="e in quickEntries"
            :key="e.id"
            :aria-pressed="zone === e.id"
            :class="{ 'is-active': zone === e.id }"
            :loading="isPageActionPending('learning-zone:' + e.id)"
            @click="runPageAction(() => changeZone(e.id), 'learning-zone:' + e.id)"
          >
            <text>{{ e.name }}</text
            ><text class="learning-arrow" aria-hidden="true">›</text>
          </button></view
        >
        <LearningSearch v-model="keyword" label="搜索资料标题或简介" @search="search" />
        <view class="learning-chips"
          ><button
            :class="{ 'is-active': !category }"
            :loading="isPageActionPending('learning-all-categories')"
            @click="runPageAction(() => changeCategory(''), 'learning-all-categories')"
          >
            {{ zone ? '分区内全部' : '全部分类' }}</button
          ><button
            v-for="c in permittedCategories"
            :key="c.id"
            :class="{ 'is-active': category === c.id }"
            :loading="isPageActionPending('learning-category:' + c.id)"
            @click="runPageAction(() => changeCategory(c.id), 'learning-category:' + c.id)"
          >
            {{ c.name }}
          </button></view
        >
        <view v-if="isCourse" class="learning-filters"
          ><LearningPicker
            label="课程"
            :value="courseID"
            :options="courseOptions"
            @change="changeCourse" /><LearningPicker
            label="资料归属"
            :value="scope"
            :options="scopeOptions"
            @change="changeScope" /><LearningPicker
            label="用途"
            :value="kind"
            :options="kindOptions"
            @change="changeKind"
        /></view>
        <button
          v-if="zone || category || keyword || submittedKeyword"
          class="learning-reset"
          :loading="isPageActionPending('learning-clear-materials')"
          @click="runPageAction(clearFilters, 'learning-clear-materials')"
        >
          重置筛选
        </button>
        <LearningMaterials
          :items="results.rows.value"
          :more="!!results.cursor.value"
          :busy="busy"
          :error="error"
          @next="more"
        />
        <view class="learning-fab-space" aria-hidden="true" /><button
          aria-label="资料投稿"
          class="floating-compose learning-fab"
          :loading="isPageActionPending('learning-contribute')"
          @click="runPageAction(openContribution, 'learning-contribute')"
        >
          +</button
        ><ResourceContribution :open="contribution" @close="contribution = false" />
      </template>
    </view>
  </AppPage>
</template>

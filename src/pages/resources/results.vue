<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import LearningMaterials from '@/components/LearningMaterials.vue'
import LearningSearch from '@/components/LearningSearch.vue'
import { getCourse, getEntry } from '@/api/learning'
import { listResources, ResourceEntryUnavailable } from '@/api/resources'
import { useLearningList } from '@/composables/use-learning-list'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { materialKinds, topicNames } from '@/types/learning'
import type { LearningEntry, CourseDetail, MaterialKind } from '@/types/learning'
import type { ResourceQuery } from '@/types/resource'
import { resourceId } from '@/utils/resource-schema'
import { RequestError } from '@/utils/request'
const filters = ref<ResourceQuery>({}),
  invalid = ref(false),
  keyword = ref(''),
  submitted = ref(''),
  entry = ref<LearningEntry | null>(null),
  course = ref<CourseDetail | null>(null)
onLoad((query) => {
  const f: ResourceQuery = {}
  for (const k of ['course_id', 'offering_id', 'entry_id'] as const) {
    if (query?.[k] !== undefined) {
      const value = query[k]
      if (!resourceId(value)) invalid.value = true
      else f[k] = value
    }
  }
  if (query?.scope !== undefined) {
    if (query.scope === 'common' && !f.offering_id) f.scope = 'common'
    else invalid.value = true
  }
  if (query?.kind !== undefined) {
    if (
      typeof query.kind === 'string' &&
      Object.prototype.hasOwnProperty.call(materialKinds, query.kind)
    )
      f.kind = query.kind as MaterialKind
    else invalid.value = true
  }
  if (
    (!f.course_id && !f.entry_id) ||
    (f.course_id && f.entry_id) ||
    (!f.course_id && (f.scope || f.kind || f.offering_id))
  )
    invalid.value = true
  filters.value = f
})
const list = useLearningList((cursor) =>
  listResources({ ...filters.value, limit: 20, cursor, q: submitted.value || undefined }),
)
const page = useLearningScreen(
  async (active) => {
    if (invalid.value) throw new Error('资料入口无效，请从学习平台重新进入。')
    const f = filters.value
    if (f.entry_id) {
      const e = await getEntry(f.entry_id).catch((failure: unknown) => {
        if (
          failure instanceof RequestError &&
          failure.statusCode === 404 &&
          failure.error_code === 'NOT_FOUND'
        )
          throw new ResourceEntryUnavailable(failure)
        throw failure
      })
      if (!active()) return
      entry.value = e
    }
    if (f.course_id) {
      const c = await getCourse(f.course_id)
      if (!active()) return
      if (f.offering_id && !c.offerings.some((o) => o.id === f.offering_id))
        throw new Error('这条开课已不可访问。')
      course.value = c
    }
    await list.read(active)
  },
  () => {
    entry.value = null
    course.value = null
    list.clear()
  },
  () => {
    keyword.value = ''
    submitted.value = ''
    list.reset()
  },
)
const { ready, gate, busy, error, notice } = page
const currentTeacher = computed(() =>
  course.value?.offerings.find((o) => o.id === filters.value.offering_id),
)
const context = computed(
  () =>
    course.value?.name ??
    (entry.value && entry.value.group !== 'quick' ? topicNames[entry.value.group] : '资料广场'),
)
const heading = computed(
  () =>
    entry.value?.name ??
    (currentTeacher.value
      ? currentTeacher.value.teacher_name + '老师专属资料'
      : filters.value.kind
        ? materialKinds[filters.value.kind]
        : '课程资料'),
)
const description = computed(() => {
  if (entry.value) return '查看该方向的学习资料。'
  if (currentTeacher.value) return '仅展示这位教师本次开课的专属资料。'
  if (filters.value.scope === 'common') return '适用于本课程各位开课教师。'
  return '包含课程通用及各开课教师的资料，具体归属见每份资料。'
})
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
    if (active()) {
      if (err instanceof RequestError && err.statusCode === 400) {
        list.reset()
        await page.reload(true)
      } else page.fail(err)
    }
  } finally {
    if (active()) busy.value = false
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
      @retry="page.reload()" />
    <navigator
      v-if="filters.entry_id && error"
      class="ui-link"
      url="/pages/resources/index"
      open-type="switchTab"
      >查看其他资料入口</navigator
    ><view v-if="ready" class="learning-stack"
      ><view class="learning-card"
        ><text class="learning-tag">{{ entry?.entry_type === 'guide' ? '资格说明' : context }}</text
        ><text class="learning-title">{{ heading }}</text>
        <template v-if="entry?.entry_type === 'guide'"
          ><template v-if="entry.guide">
            <text class="learning-body learning-copy">{{ entry.guide.body }}</text
            ><view class="learning-facts">
              <text>适用范围</text><text>{{ entry.guide.audience }}</text
              ><text>适用学年</text><text>{{ entry.guide.academic_year }}</text
              ><text>信息出处</text><text>{{ entry.guide.source }}</text
              ><text v-if="entry.guide.source_url">来源链接</text
              ><text v-if="entry.guide.source_url" selectable>{{ entry.guide.source_url }}</text
              ><text>更新时间</text><text>{{ entry.guide.updated_date }}</text></view
            ></template
          ><text v-else class="learning-body"
            >资格说明待补充，请以学校或学院正式通知为准。</text
          ></template
        >
        <text v-else class="learning-meta">{{ description }}</text></view
      ><view class="learning-section"
        ><text class="learning-heading">{{
          entry?.entry_type === 'guide' ? '关联资料' : '在当前范围内搜索'
        }}</text
        ><LearningSearch v-model="keyword" label="在当前范围内搜索资料" @search="search" /></view
      ><view class="learning-section"
        ><LearningMaterials
          :items="list.rows.value"
          :more="!!list.cursor.value"
          :busy="busy"
          :error="error"
          @next="more" /></view></view
  ></AppPage>
</template>

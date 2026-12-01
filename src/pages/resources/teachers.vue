<script setup lang="ts">
import { computed, ref } from 'vue'
import LearningRow from '@/components/LearningRow.vue'
import LearningHero from '@/components/LearningHero.vue'
import AppPage from '@/components/AppPage.vue'
import LearningSearch from '@/components/LearningSearch.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import LearningPicker from '@/components/LearningPicker.vue'
import type { CatalogItem } from '@/types/learning'
import { listLearningColleges, listTeachers } from '@/api/learning'
import { useLearningList } from '@/composables/use-learning-list'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { collectLearningPages, learningLink } from '@/utils/learning'
const collegeId = ref(''),
  colleges = ref<CatalogItem[]>([])
const options = computed(() => [
  { value: '', name: '全部学院' },
  ...colleges.value.map((c) => ({ value: c.id, name: c.name })),
])
const selectedCollegeName = computed(
  () => (options.value.find((option) => option.value === collegeId.value) ?? options.value[0]).name,
)
const keyword = ref(''),
  submitted = ref('')
const list = useLearningList((cursor) =>
  listTeachers({
    limit: 20,
    cursor,
    college_id: collegeId.value || undefined,
    q: submitted.value || undefined,
  }),
)
const page = useLearningScreen(
  async (active) => {
    const values = await collectLearningPages(listLearningColleges, active)
    if (!active()) return
    colleges.value = values
    if (collegeId.value && !values.some((c) => c.id === collegeId.value)) {
      collegeId.value = ''
      list.reset()
    }
    await list.read(active)
  },
  () => {
    colleges.value = []
    list.clear()
  },
  () => {
    collegeId.value = ''
    keyword.value = ''
    submitted.value = ''
    list.reset()
  },
)
const { ready, gate, busy, notice, error, canApply } = page
function selectCollege(value: string) {
  collegeId.value = value
  return search()
}
function search() {
  submitted.value = keyword.value.trim()
  list.reset()
  return page.reload(true)
}
function clearFilters() {
  collegeId.value = ''
  keyword.value = ''
  return search()
}
async function more() {
  if (busy.value) return
  busy.value = true
  const active = page.ticket()
  try {
    await list.more(active)
  } catch (err) {
    if (active()) page.fail(err)
  } finally {
    if (active()) busy.value = false
  }
}
</script>
<template>
  <AppPage learning responsive-padding
    ><LearningPageStatus
      :gate="gate"
      :busy="busy"
      :notice="notice"
      :error="error"
      @retry="page.reload()"
    /><view v-if="ready" class="learning-stack"
      ><LearningHero title="教师名录" description="按姓名或学院查找教师，查看对应开课。" />
      <view class="learning-filters">
        <LearningSearch v-model="keyword" label="搜索教师姓名或学院" @search="search" />
        <view class="learning-college-controls">
          <view class="learning-college-filter" :class="{ 'has-selection': !!collegeId }">
            <LearningPicker
              label="所属学院"
              hide-label
              :primary="selectedCollegeName"
              :value="collegeId"
              :options="options"
              @change="selectCollege"
            />
          </view>
          <button
            id="clear-teacher-filters"
            class="ui-button"
            :loading="isPageActionPending('clear-teacher-filters')"
            @click="runPageAction(clearFilters, 'clear-teacher-filters')"
          >
            清空筛选
          </button>
        </view>
      </view>
      <view v-if="list.rows.value.length" class="learning-rows"
        ><LearningRow
          v-for="t in list.rows.value"
          :key="t.id"
          :url="learningLink('teacher', { id: t.id })"
          :title="t.name"
          :subtitle="t.college_name" /></view
      ><text v-if="!busy && !error && !list.rows.value.length" class="ui-state">未找到教师。</text
      ><button
        v-if="list.cursor.value"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('learning-teachers-more')"
        @click="runPageAction(more, 'learning-teachers-more')"
      >
        加载更多
      </button>
      <template v-if="canApply">
        <view class="learning-fab-space" aria-hidden="true" />
        <navigator
          id="add-teacher"
          class="floating-compose learning-fab learning-catalog-fab learning-teacher-fab"
          :url="learningLink('application-form', { type: 'teacher', name: submitted })"
          ><text aria-hidden="true">＋</text><text>新增教师</text></navigator
        >
      </template></view
    ></AppPage
  >
</template>

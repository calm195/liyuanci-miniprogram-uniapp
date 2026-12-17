<script setup lang="ts">
import { ref } from 'vue'
import AppPage from '@/components/AppPage.vue'
import LearningRow from '@/components/LearningRow.vue'
import LearningPageStatus from '@/components/LearningPageStatus.vue'
import { listLearningApplications } from '@/api/learning'
import { useLearningList } from '@/composables/use-learning-list'
import { useLearningScreen } from '@/composables/use-learning-screen'
import { applicationStates, applicationKinds, type ApplicationStatus } from '@/types/learning'
import { applicationTitle } from '@/utils/learning-application'
import { learningLink } from '@/utils/learning'
import { displayTime } from '@/utils/time'
const status = ref<ApplicationStatus | ''>('')
const list = useLearningList((cursor) =>
  listLearningApplications(status.value || undefined, cursor),
)
const { rows, cursor } = list
const page = useLearningScreen(list.read, list.clear, () => {
  status.value = ''
  list.reset()
})
const { busy, gate, error, ready, notice } = page
function select(value: ApplicationStatus | '') {
  status.value = value
  list.reset()
  return page.reload(true)
}
async function more() {
  const active = page.ticket()
  if (busy.value) return
  busy.value = true
  try {
    await list.more(active)
  } catch (e) {
    if (active()) page.fail(e)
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
      @retry="page.reload()"
    />
    <view v-if="ready" class="learning-stack"
      ><view class="learning-card"
        ><text class="learning-title">我补充的课程信息</text
        ><text class="learning-meta">查看送审内容、审核结果和已发布的记录。</text></view
      >
      <view class="learning-chips"
        ><button
          :class="{ 'is-active': !status }"
          :loading="isPageActionPending('applications-all')"
          @click="runPageAction(() => select(''), 'applications-all')"
        >
          全部</button
        ><button
          v-for="(name, key) in applicationStates"
          :key="key"
          :class="{ 'is-active': status === key }"
          :loading="isPageActionPending('applications-status-' + key)"
          @click="runPageAction(() => select(key), 'applications-status-' + key)"
        >
          {{ name }}
        </button></view
      >
      <view v-if="rows.length" class="learning-rows"
        ><LearningRow
          v-for="a in rows"
          :key="a.id"
          :title="applicationTitle(a) || applicationKinds[a.type]"
          :subtitle="applicationKinds[a.type] + ' · ' + displayTime(a.submitted_at)"
          :tag="applicationStates[a.status]"
          :url="learningLink('application', { id: a.id })"
      /></view>
      <text v-else class="ui-state">暂无符合条件的课程信息补充记录。</text>
      <button
        v-if="cursor"
        class="ui-button"
        :disabled="busy"
        :loading="isPageActionPending('applications-more')"
        @click="runPageAction(more, 'applications-more')"
      >
        加载更多
      </button></view
    ></AppPage
  >
</template>

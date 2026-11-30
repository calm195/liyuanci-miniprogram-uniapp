<script setup lang="ts">
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })
import type { ResourceSummary } from '@/types/resource'
import { resourceContext } from '@/utils/learning'
import LearningRow from '@/components/LearningRow.vue'
defineProps<{ items: ResourceSummary[]; busy: boolean; more: boolean; error: string }>()
const emit = defineEmits<{ next: [] }>()
</script>
<template>
  <view class="learning-list"
    ><view v-if="items.length" class="learning-rows"
      ><LearningRow
        v-for="item in items"
        :key="item.id"
        :url="'/pages/resources/detail?id=' + item.id"
        :title="item.title"
        :subtitle="resourceContext(item)"
        :valid="item.feedback_summary.valid"
    /></view>
    <view v-if="!busy && !error && !items.length" class="learning-empty"
      ><text class="learning-row-title">未找到相关资料</text
      ><text class="learning-meta">可更换关键词或查看其他分类。</text></view
    >
    <button
      v-if="more"
      class="ui-button"
      :disabled="busy"
      :loading="isPageActionPending('learning-next')"
      @click="runPageAction(() => emit('next'), 'learning-next')"
    >
      加载更多
    </button></view
  >
</template>

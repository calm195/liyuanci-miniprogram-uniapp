<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import AppNotice from '@/components/AppNotice.vue'
import { ref } from 'vue'
import AppPage from '@/components/AppPage.vue'
import ContentSearchBar from '@/components/ContentSearchBar.vue'
import GuidePreview from '@/components/GuidePreview.vue'
import { useGuideList } from '@/composables/use-guide-list'
import { guideCategories, listGuides, type GuideCategory } from '@/api/guides'

const selection = ref<GuideCategory | ''>('')
const keyword = ref('')
const categories = [{ value: '', label: '全部' }, ...guideCategories] as const
const { items, error, busy, cursor, load, clear } = useGuideList((next) =>
  listGuides(selection.value, next, keyword.value),
)
function search(value: string) {
  keyword.value = value
  clear()
  return load()
}
function select(value: GuideCategory | '') {
  if (selection.value === value) return
  selection.value = value
  clear()
  return load()
}
</script>
<template>
  <AppPage responsive-padding>
    <ContentSearchBar
      :keyword="keyword"
      sort="time"
      placeholder="搜索攻略标题"
      hide-sort
      @search="search"
    />
    <scroll-view class="guide-filter-scroll" scroll-x :show-scrollbar="false">
      <view class="learning-chips guide-filters">
        <button
          v-for="item in categories"
          :key="item.value"
          :class="{ 'is-active': item.value === selection }"
          :aria-pressed="item.value === selection"
          @click="select(item.value)"
        >
          {{ item.label }}
        </button>
      </view>
    </scroll-view>
    <GuidePreview v-for="item in items" :key="item.id" :item="item" />
    <text v-if="busy && !items.length" class="ui-state">正在读取攻略…</text>
    <text v-if="!busy && !items.length && !error" class="ui-state">
      {{ keyword ? '没有找到匹配的攻略。' : '这个分类暂无攻略。' }}
    </text>
    <AppNotice :message="error" kind="error" />
    <AutomaticRead
      scope="guides/index"
      :enabled="!!(error && !cursor)"
      :busy="!!busy"
      @read="load(false)"
    /><button
      v-if="cursor"
      class="ui-button"
      :disabled="busy"
      :loading="busy && !!cursor"
      @click="load(!!cursor)"
    >
      加载下一页
    </button>
  </AppPage>
</template>
<style scoped>
.guide-filter-scroll {
  max-width: 100%;
  margin: 0 0 24rpx;
  white-space: nowrap;
}
.guide-filters {
  display: inline-flex;
  width: max-content;
  flex-wrap: nowrap;
}
.guide-filters button {
  flex: 0 0 auto;
}
</style>

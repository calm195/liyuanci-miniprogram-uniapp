<script setup lang="ts">
import { computed, ref } from 'vue'
import AppSheet from '@/components/AppSheet.vue'
import { boxCategories, boxEvents } from '@/api/task-box'
import { useBoxScope } from '@/composables/use-box-scope'
import { categories, type WishInput } from '@/types/wish'
type Category = WishInput['category'] | ''
const props = defineProps<{
  category: Category
  name: string
  eventId: string
  disabled: boolean
}>()
const emit = defineEmits<{ choose: [category: Category, name: string] }>()
const shortcut = ref('')
const expanded = ref(false)
const items = ref<string[]>([])
const error = ref('')
const busy = ref(false)
const query = ref('')
const next = ref('')
const caption = computed(() =>
  props.eventId
    ? '指定期次'
    : props.category === 'task_box'
      ? props.name
        ? '任务盒 · ' + props.name
        : '全部任务盒'
      : categories.find((i) => i.value === props.category)?.label || '全部分类',
)
let run = 0
const scope = useBoxScope(
  async () => {
    const active = scope.active()
    try {
      const rows = await boxEvents()
      if (active()) shortcut.value = rows[0]?.category.trim() || ''
    } catch {
      if (active()) shortcut.value = ''
    }
  },
  () => {
    close()
    shortcut.value = ''
    query.value = ''
  },
)
function close() {
  run++
  expanded.value = false
  busy.value = false
  items.value = []
  next.value = ''
  error.value = ''
}
async function load(more = false) {
  if (more && (!next.value || busy.value)) return
  const active = scope.active()
  const ticket = ++run
  expanded.value = true
  error.value = ''
  busy.value = true
  const cursor = more ? next.value : ''
  const q = query.value.trim()
  if (!more) {
    items.value = []
    next.value = ''
  }
  try {
    if (Array.from(q).length > 40) {
      error.value = '请输入最多 40 字的类别名。'
      return
    }
    const result = await boxCategories(q, cursor)
    if (!active() || ticket !== run) return
    if (result.next_cursor && result.next_cursor === cursor) throw Error()
    items.value = Array.from(new Set([...items.value, ...result.items.map((i) => i.name)]))
    next.value = result.next_cursor || ''
  } catch {
    if (active() && ticket === run) error.value = '任务盒类别暂不可用，请重试。'
  } finally {
    if (active() && ticket === run) busy.value = false
  }
}
function choose(category: Category, name = '') {
  if (props.disabled) return
  close()
  emit('choose', category, name)
}
</script>
<template>
  <view class="filter-choice shortcuts">
    <button
      class="chip"
      :disabled="disabled"
      :class="{ active: !category && !eventId }"
      @click="choose('')"
    >
      全部
    </button>
    <button
      v-if="shortcut"
      class="chip"
      :class="{ active: shortcut === name }"
      :disabled="disabled"
      @click="choose('task_box', shortcut)"
    >
      {{ shortcut }}
    </button>
    <button class="chip more" :disabled="disabled" @click="load()">{{ caption }} ▾</button>
  </view>
  <AppSheet v-if="expanded" title="选择分类" @close="close">
    <view class="ui-stack">
      <view class="filter-choice">
        <button class="chip" :class="{ active: !category && !eventId }" @click="choose('')">
          全部
        </button>
        <button
          v-for="item in categories"
          :key="item.value"
          class="chip"
          :class="{ active: category === item.value }"
          @click="choose(item.value)"
        >
          {{ item.label }}
        </button>
      </view>
      <text class="ui-section-title">任务盒类别</text>
      <view class="filter-choice">
        <input
          v-model="query"
          class="ui-input"
          placeholder="搜索类别名称"
          confirm-type="search"
          @confirm="load()"
        />
        <button class="chip" @click="load()">查找</button>
      </view>
      <view class="filter-choice">
        <button
          class="chip"
          :class="{ active: category === 'task_box' && !name && !eventId }"
          @click="choose('task_box')"
        >
          全部任务盒
        </button>
        <button
          v-for="item in items"
          :key="item"
          class="chip"
          :class="{ active: name === item }"
          @click="choose('task_box', item)"
        >
          {{ item }}
        </button>
      </view>
      <text v-if="busy" class="ui-meta">正在读取类别…</text>
      <button v-else-if="error" class="ui-button" @click="load()">{{ error }}</button>
      <button v-else-if="next" class="ui-button" @click="load(true)">更多类别</button>
      <text v-else-if="!items.length" class="ui-meta">暂无符合条件的类别</text>
    </view>
  </AppSheet>
</template>
<style scoped>
.filter-choice {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14rpx;
  margin: 16rpx 0;
}
.filter-choice .chip {
  margin: 0;
  max-width: 100%;
  padding: 16rpx 22rpx;
  line-height: 1.4;
  font-size: 26rpx;
  border-radius: 30rpx;
  color: var(--theme-ink);
  background: var(--theme-surface);
  border: 1px solid var(--theme-line);
  overflow-wrap: anywhere;
}
.filter-choice .active {
  color: var(--theme-teal);
  background: var(--theme-mint);
  border-color: var(--theme-teal);
}
.chip::after {
  border: 0;
}
.filter-choice .more {
  margin-left: auto;
}
.filter-choice input {
  flex: 1;
  min-width: 0;
}
.filter-choice.shortcuts {
  margin: 18rpx 0 30rpx;
}
.shortcuts button.chip {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 63rpx;
  max-width: 100%;
  padding: 0 23rpx;
  color: #606e78;
  background: white;
  border-radius: 18rpx;
  border: 2rpx solid #ece2d6;
  font-size: 24rpx;
}
.shortcuts button.chip.active {
  background: #ad4a37;
  border-color: #ad4a37;
  color: white;
  font-weight: 700;
}
.shortcuts button.more {
  margin-left: auto;
  padding: 0 8rpx;
  border: none;
  color: #887b70;
  background: none;
  font-size: 22rpx;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
const props = defineProps<{
  items: { id: string; message: string; available: boolean; done: boolean }[]
}>()
defineEmits<{ jump: [id: string]; dismiss: [id: string] }>()
// 只显示已有结论的回执，后台查询期间不占用评论区。
const completed = computed(() => props.items.filter((item) => item.done))
</script>
<template>
  <scroll-view v-if="completed.length" scroll-y class="receipts">
    <view v-for="item in completed" :key="item.id" class="receipt" role="status">
      <text class="receipt-copy">{{ item.message }}</text>
      <button v-if="item.available" class="ce-link" @click="$emit('jump', item.id)">
        查看刚发表
      </button>
      <button
        class="ce-link"
        :class="{ dismiss: item.available }"
        @click="$emit('dismiss', item.id)"
      >
        {{ item.available ? '收起' : '知道了' }}
      </button>
    </view>
  </scroll-view>
</template>
<style scoped lang="scss">
@use '@/styles/comment-link.scss';
.receipts {
  max-height: 280rpx;
}
.receipt {
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 18rpx 24rpx;
  border-radius: 22rpx;
  background: var(--theme-mint);
  color: var(--theme-teal);
  font-size: 26rpx;
  margin: 20rpx 0;
}
.receipt-copy {
  margin-bottom: 0;
  flex: 1;
  letter-spacing: 0.02em;
  overflow-wrap: anywhere;
}
.receipt .ce-link {
  min-height: 60rpx;
  font-weight: 650;
}
.receipt .dismiss {
  color: var(--theme-muted);
}
</style>

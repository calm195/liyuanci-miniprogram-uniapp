<script setup lang="ts">
import { useUserStore } from '@/stores/user'
defineProps<{ gate: string; busy: boolean; error: string; notice?: string }>()
const emit = defineEmits<{ retry: [] }>()
const user = useUserStore()
</script>
<template>
  <view v-if="gate" class="learning-stack">
    <view class="learning-card"
      ><text class="learning-title">学习平台与资料广场</text
      ><text class="learning-meta">查询课程与开课教师，浏览学习资料和专题指南。</text></view
    >
    <view class="learning-section"
      ><text class="learning-heading">访问说明</text
      ><view class="learning-empty"
        ><text class="learning-row-title">{{ gate }}</text
        ><LoginLink v-if="!user.isLoggedIn" class="ui-link">微信登录</LoginLink
        ><navigator
          v-else-if="user.user?.verification !== 'verified'"
          class="ui-link"
          url="/pages/verification/index"
          >查看学生认证</navigator
        ></view
      ></view
    >
  </view>
  <AppNotice :message="error" kind="error" /><AppNotice :message="notice || ''" kind="info" />
  <button
    v-if="error && !busy"
    class="ui-button"
    :loading="isPageActionPending('learning-retry')"
    @click="runPageAction(() => emit('retry'), 'learning-retry')"
  >
    重新加载</button
  ><text v-if="busy" class="ui-state">正在加载…</text>
</template>

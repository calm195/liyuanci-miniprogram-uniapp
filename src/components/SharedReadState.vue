<script setup lang="ts">
import {
  openSharedContentDestination,
  isShareBrowseOnly,
  type SharedContentKind,
} from '@/utils/shared-content-navigation'
import { sections } from '@/utils/share-config'
defineProps<{ kind: SharedContentKind; busy?: boolean; retryable?: boolean }>()
const emit = defineEmits<{ retry: [] }>()
const browsing = isShareBrowseOnly()
</script>
<template>
  <view class="read-state">
    <template v-if="busy"
      ><view class="skeleton" /><view class="skeleton stub" />正在读取公开内容…</template
    >
    <template v-else>
      <image class="koi" src="/static/illustrations/profile-koi.png" mode="aspectFit" />
      <view class="section-name">{{
        retryable ? '暂时没有加载成功' : '这条内容暂时无法查看'
      }}</view>
      <view>{{ retryable ? '请检查网络连接后再试。' : '原内容可能已撤回、到期或不再公开。' }}</view>
      <button v-if="retryable" class="primary" @click="emit('retry')">重试</button>
      <button v-if="!browsing" class="secondary" @click="openSharedContentDestination(kind)">
        去{{ sections[kind].name }}看看
      </button>
    </template>
  </view>
</template>
<style scoped>
.read-state {
  text-align: center;
  padding: 100rpx 32rpx;
  color: var(--theme-muted);
  font-size: 28rpx;
}
.koi {
  height: 160rpx;
  width: 180rpx;
}
.section-name {
  color: var(--theme-ink);
  font-size: 34rpx;
  font-weight: 650;
  margin: 24rpx 0;
}
.skeleton {
  height: 80rpx;
  border-radius: 24rpx;
  margin: 24rpx auto;
  background: var(--theme-line);
}
.stub {
  width: 65%;
}
.primary,
.secondary {
  margin-top: 28rpx;
  min-height: 44px;
  border-radius: 24rpx;
  color: var(--theme-ink);
  background: var(--theme-surface);
  font-size: 29rpx;
  line-height: 44px;
}
.primary {
  background: #bd4c34;
  color: #fff;
}
</style>

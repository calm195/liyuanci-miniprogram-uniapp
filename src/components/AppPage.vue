<script setup lang="ts">
import AppNoticeHost from '@/components/AppNoticeHost.vue'
import { usePageNotices } from '@/composables/use-page-notices'
import { useThemeStore } from '@/stores/theme'
import EntryPrompts from '@/components/EntryPrompts.vue'
import AppTabBar from '@/components/AppTabBar.vue'
import type { MainTab } from '@/utils/navigation'
defineProps<{
  tab?: MainTab
  title?: string
  brand?: boolean
  hideEntryPrompts?: boolean
  hideEntryGuide?: boolean
  responsivePadding?: boolean
  learning?: boolean
  boxLayout?: boolean
  shareLanding?: boolean
}>()
const emit = defineEmits<{ loginCancel: []; tabReselect: [] }>()
const theme = useThemeStore()
const notifications = usePageNotices()
// 主页面恢复品牌导航，胶囊所在行本身承载标题，不再额外叠加一段顶部留白。
let statusBarHeight = 0
let navigationHeight = 44
let navigationRight = 20
// #ifdef MP-WEIXIN
const windowInfo = uni.getSystemInfoSync()
statusBarHeight = windowInfo.statusBarHeight || 0
const capsule = uni.getMenuButtonBoundingClientRect?.()
if (capsule?.height && capsule.top >= statusBarHeight) {
  navigationHeight = Math.max(44, capsule.height + (capsule.top - statusBarHeight) * 2)
  navigationRight = Math.max(20, windowInfo.windowWidth - capsule.left + 12)
}
// #endif
</script>
<template>
  <view
    class="page"
    :class="{
      'has-tabs': tab,
      'box-layout': boxLayout,
      'share-landing': shareLanding,
      'box-dark': boxLayout && theme.mode === 'dark',
      'responsive-padding': responsivePadding,
      'profile-surface': tab === 'mine',
      'profile-dark': tab === 'mine' && theme.mode === 'dark',
      'learning-surface': learning,
      'learning-dark': learning && theme.mode === 'dark',
    }"
    :style="`${theme.variables};--status-bar-height:${statusBarHeight}px;--navigation-height:${navigationHeight}px;--navigation-right:${navigationRight}px`"
  >
    <AppNoticeHost
      :items="notifications.items.value"
      :with-app-header="!!tab && !learning"
      @dismiss="notifications.dismiss"
    />
    <view v-if="tab && !learning" class="app-header">
      <view v-if="tab === 'mine'" class="app-header-inner profile-title">
        <text class="ui-text-reset">{{ title }}</text>
      </view>
      <view v-else class="app-header-inner">
        <image src="/static/illustrations/brand-koi.png" class="brand-koi" mode="aspectFit" />
        <text class="brand-title">鲤愿池</text>
      </view>
    </view>
    <view class="page-content"><slot /></view>
    <AppTabBar v-if="tab" :active="tab" @reselect="emit('tabReselect')" />
    <EntryPrompts
      v-if="isPageVisible && !hideEntryPrompts"
      :hide-guide="hideEntryGuide"
      @login-cancel="emit('loginCancel')"
    />
  </view>
</template>

<style scoped>
.page,
.page.responsive-padding {
  padding: 24rpx 40rpx;
  padding-bottom: calc(48rpx + env(safe-area-inset-bottom));
}
.page.has-tabs,
.page.responsive-padding.has-tabs {
  padding-top: 0;
  padding-bottom: calc(148rpx + env(safe-area-inset-bottom));
}
.app-header {
  position: sticky;
  top: 0;
  z-index: 8;
  margin: 0 -40rpx;
  padding: var(--status-bar-height) var(--navigation-right) 0 40rpx;
  background: var(--theme-canvas);
}
.app-header-inner {
  display: flex;
  align-items: center;
  gap: 16rpx;
  height: var(--navigation-height);
}
.brand-koi {
  width: 56rpx;
  height: 56rpx;
  flex-shrink: 0;
  border-radius: 50%;
}
.brand-title {
  margin: 0;
  color: var(--theme-ink);
  font-size: 40rpx;
  font-weight: 750;
  line-height: 1.4;
}
.has-tabs .page-content {
  padding-top: 8rpx;
}
/* 个人页的导航底色与荷塘顶部衔接，其他主页面继续使用品牌栏。 */
.page.has-tabs.profile-surface {
  --profile-paper: #f8f7f4;
  --profile-sky: #fff1e2;
  --profile-surface: #fff;
  --profile-ink: #12233e;
  --profile-muted: #64748b;
  --profile-line: #e6eaef;
  --profile-glass: rgba(255, 255, 255, 0.9);
  padding-left: 0;
  padding-right: 0;
  background: var(--profile-paper);
  color: var(--profile-ink);
}
.page.has-tabs.profile-dark {
  --profile-paper: #101923;
  --profile-sky: #1b2735;
  --profile-surface: #1b2735;
  --profile-ink: #eff5fc;
  --profile-muted: #adb9c9;
  --profile-line: #303d4c;
  --profile-glass: rgba(27, 39, 53, 0.92);
}
.profile-surface .app-header {
  margin: 0;
  padding-left: var(--navigation-right);
  background: var(--profile-sky);
}
.profile-title {
  justify-content: center;
  font-size: 16px;
  font-weight: 650;
  line-height: 1.25;
}
.profile-surface .page-content {
  padding: 0;
  max-width: 560px;
}
.page.learning-surface.responsive-padding {
  min-height: calc(100vh - var(--window-top, 0px));
  padding-top: 16px;
  padding-right: 16px;
  padding-left: 16px;
  background: var(--learn-paper);
  color: var(--learn-ink);
}
.page.learning-surface.responsive-padding:not(.has-tabs) {
  padding-bottom: calc(24px + env(safe-area-inset-bottom));
}
.learning-surface.has-tabs .page-content {
  padding-top: 0;
}
.page.box-layout {
  padding: 16rpx 31rpx calc(54rpx + env(safe-area-inset-bottom));
  background: #fefdf9;
}
.page.box-layout.has-tabs {
  padding-top: 0;
  padding-bottom: calc(180rpx + env(safe-area-inset-bottom));
}
.box-layout .app-header {
  margin: 0 -31rpx;
  padding-left: 31rpx;
}
.box-layout .page-content {
  padding-top: 0;
}
.box-layout.has-tabs .page-content {
  padding-top: 16rpx;
}
.page.box-layout.box-dark {
  background: var(--theme-canvas);
  --pond-ink: var(--theme-ink);
  --pond-canvas: var(--theme-canvas);
  --pond-divider: var(--theme-line);
}
.page.responsive-padding.share-landing {
  padding: 14rpx 30rpx calc(48rpx + env(safe-area-inset-bottom));
}
</style>

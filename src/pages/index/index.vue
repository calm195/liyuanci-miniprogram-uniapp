<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { openMainPage } from '@/utils/navigation'
import { ref, watch } from 'vue'
import { onHide, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import AppIcon from '@/components/AppIcon.vue'
import HotContentList from '@/components/HotContentList.vue'
import TaskBoxEntries from '@/components/TaskBoxEntries.vue'
import HomeBanners from '@/components/HomeBanners.vue'
import GuidePreview from '@/components/GuidePreview.vue'
import { recommendedGuides, type GuideCard } from '@/api/guides'
import { session } from '@/utils/session'
import { useHotContent } from '@/composables/use-hot-content'
import { useUserStore } from '@/stores/user'
import { config } from '@/config'
const user = useUserStore()
const boxes = ref<InstanceType<typeof TaskBoxEntries> | null>(null)
const banners = ref<InstanceType<typeof HomeBanners> | null>(null)
const recommendations = ref<GuideCard[]>([])
const recommendationError = ref(false)
const readingGuides = ref(false)
const recommendationReady = ref(false)
let recommendationGeneration = 0
let visible = false
async function refreshGuides() {
  if (!visible || config.useMock) return
  const run = ++recommendationGeneration
  const account = session.getEpoch()
  const active = () => visible && run === recommendationGeneration && account === session.getEpoch()
  readingGuides.value = true
  recommendationError.value = false
  try {
    const result = await recommendedGuides()
    if (active()) {
      recommendations.value = result.items
      recommendationReady.value = true
    }
  } catch {
    if (active()) {
      recommendations.value = []
      recommendationError.value = true
    }
  } finally {
    if (active()) readingGuides.value = false
  }
}
const {
  wish: hotWishes,
  whisper: hotWhispers,
  busy: hotBusy,
  errors: hotErrors,
  load: loadHot,
} = useHotContent()
const refreshHot = () => Promise.all([loadHot('wish'), loadHot('whisper')])
onShow(() => {
  visible = true
  void refreshHot()
  void banners.value?.show()
  void refreshGuides()
})
function leave() {
  visible = false
  recommendationGeneration++
  readingGuides.value = false
  banners.value?.hide()
}
onHide(leave)
onUnload(leave)
watch(banners, (instance) => {
  if (visible) void instance?.show()
})
watch(
  () => session.getEpoch(),
  () => {
    recommendations.value = []
    recommendationReady.value = false
    void refreshGuides()
  },
  { flush: 'sync' },
)
const shortcuts = [
  {
    label: '许个心愿',
    caption: '让善意发生',
    art: 'entry-wish',
    url: '/pages/wishes/shortcut?compose=1',
  },
  { label: '说说悄悄话', caption: '有人在听', art: 'entry-whisper', url: '/pages/whispers/editor' },
  {
    label: '找个搭子',
    caption: '遇见同路人',
    art: 'entry-buddy',
    url: '/pages/wishes/shortcut?category=team',
  },
]
function openShortcut(url: string) {
  return uni.navigateTo({ url })
}
onPullDownRefresh(async () => {
  try {
    await Promise.all([
      refreshHot(),
      refreshGuides(),
      banners.value?.refresh(),
      boxes.value?.refresh(),
    ])
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage :box-layout="boxes?.active" responsive-padding tab="home" title="鲤愿池" brand>
    <view v-if="config.useMock" class="notice">合成演示 · 不发送 API</view>
    <view v-if="!boxes?.active" class="greeting-row">
      <view class="greeting-copy"
        ><AppIcon name="sun" :size="34" /><text class="ui-text">嗨，今天也有好运气</text></view
      >
      <navigator
        v-if="user.isLoggedIn"
        url="/pages/profile/index"
        open-type="switchTab"
        class="ui-link small-link"
        >我的主页 ›</navigator
      ><LoginLink v-else class="small-link">登录 ›</LoginLink>
    </view>
    <HomeBanners ref="banners" :box-layout="boxes?.active" />
    <view class="quick-grid" :class="{ festival: boxes?.active }">
      <view
        v-for="entry in shortcuts"
        :key="entry.label"
        role="button"
        class="quick-entry"
        hover-class="tap-feedback"
        @click="runPageAction(() => openShortcut(entry.url))"
      >
        <view class="quick-icon"><AppIcon :name="entry.art" :size="108" /></view>
        <text class="ui-text">{{ entry.label }}</text
        ><text class="ui-text-reset entry-caption">{{ entry.caption }}</text>
      </view>
    </view>
    <TaskBoxEntries v-if="!config.useMock" ref="boxes" />
    <navigator url="/pages/matchmaking/index" class="ui-link matchmaking-entry">
      <AppIcon name="heart" :size="48" />
      <view
        ><text class="ui-section-title">包分配活动</text
        ><text class="ui-copy">填写期待，随活动认识一位新朋友</text></view
      >
      <text class="ui-text-reset small-link">查看 ›</text>
    </navigator>
    <view v-if="!config.useMock">
      <view class="section-heading">
        <text class="ui-section-title">推荐攻略</text>
        <navigator class="ui-link small-link" url="/pages/guides/index">全部攻略 ›</navigator>
      </view>
      <GuidePreview v-for="item in recommendations" :key="item.id" :item="item" recommended />
      <text
        v-if="recommendationReady && !recommendationError && !recommendations.length"
        class="ui-state"
      >
        暂无可推荐攻略。
      </text>
      <AutomaticRead
        scope="index/index"
        :enabled="recommendationError"
        :busy="readingGuides"
        @read="refreshGuides()"
      />
    </view>
    <view
      role="button"
      class="kindness-strip"
      @click="runPageAction(() => openMainPage('/pages/wishes/index'))"
      ><AppIcon name="notice" :size="32" /><text class="ui-text"
        >今日锦鲤 · 你也可以成为别人的锦鲤</text
      ></view
    >
    <view v-if="!config.useMock">
      <view class="section-heading"><text class="ui-section-title">本周热点</text></view>
      <view class="section-heading">
        <text class="ui-copy">热门心愿</text>
        <navigator class="ui-link small-link" url="/pages/hot-content/index?kind=wish"
          >查看更多 ›</navigator
        >
      </view>
      <HotContentList :items="hotWishes.slice(0, 3)" :busy="hotBusy.wish" :error="hotErrors.wish" />
      <view class="section-heading">
        <text class="ui-copy">热门悄悄话</text>
        <navigator class="ui-link small-link" url="/pages/hot-content/index?kind=whisper"
          >查看更多 ›</navigator
        >
      </view>
      <HotContentList
        :items="hotWhispers.slice(0, 3)"
        :busy="hotBusy.whisper"
        :error="hotErrors.whisper"
      />
    </view>
    <text class="ui-text-reset page-footnote">许愿有人应，悄悄话有人听。</text>
  </AppPage>
</template>
<style scoped>
.greeting-row {
  padding: 10rpx 0;
}
.quick-grid {
  margin: 0 0 12rpx;
  padding: 8rpx 0 12rpx;
  gap: 16rpx;
}
.page .quick-grid .quick-entry {
  color: #1c1714;
  font-size: 28rpx;
  border-radius: 24rpx;
  padding: 12rpx;
}
.quick-grid .ui-text {
  margin-top: 8rpx;
}
.quick-grid .entry-caption {
  font-size: 22rpx;
  color: #929fa9;
}
.section-heading {
  margin: 0;
  padding: 20rpx 2rpx 12rpx;
}
.section-heading + .section-heading {
  padding-top: 0;
}
.matchmaking-entry {
  display: flex;
  align-items: center;
  gap: 22rpx;
  margin: 0 0 16rpx;
  padding: 24rpx;
  border-radius: 32rpx;
  background: var(--theme-mint);
  color: var(--theme-ink);
}
.matchmaking-entry view {
  flex: 1;
  display: grid;
  gap: 8rpx;
  font-size: 24rpx;
}
.quick-icon {
  line-height: 0;
}
.page .quick-grid.festival {
  display: flex;
  gap: 0;
  margin: 26rpx 0 30rpx;
  padding: 0;
}
.page .quick-grid.festival .quick-entry {
  flex: 1;
  display: flex;
  gap: 0;
  align-items: center;
  flex-direction: column;
  padding: 0;
  margin: 0;
  min-height: 0;
  background: none;
  box-shadow: none;
  border: 0;
}
.festival .quick-icon {
  height: 108rpx;
  width: 108rpx;
  border-radius: 50%;
  box-shadow: 0 10rpx 34rpx #7044251c;
  margin-bottom: 13rpx;
}
.page .quick-grid.festival .ui-text {
  font-size: 27rpx;
  font-weight: 700;
  line-height: 37rpx;
  margin: 0;
}
.page .quick-grid.festival .entry-caption {
  font-size: 21rpx;
  line-height: 35rpx;
  margin: 0;
  color: #a3adb6;
  font-weight: 400;
}
</style>

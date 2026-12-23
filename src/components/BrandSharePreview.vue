<script setup lang="ts">
import { brandDrawing as d } from '@/api/share'
import { onMounted, ref } from 'vue'
import { useThemeStore } from '@/stores/theme'
import AppIcon from '@/components/AppIcon.vue'
import { openSharedContentDestination, isShareBrowseOnly } from '@/utils/shared-content-navigation'
import { mainNavigation } from '@/utils/navigation'

const props = defineProps<{ full?: boolean }>()
const emit = defineEmits<{ share: [] }>()
const theme = useThemeStore()
const browseOnly = isShareBrowseOnly()
const opening = ref(false)
const error = ref('')

onMounted(() => uni.setNavigationBarTitle?.({ title: '鲤愿池' }))

function openHome() {
  if (browseOnly || opening.value) return
  opening.value = true
  error.value = ''
  // 重建首页可清除原页面实例及其分享参数，首页本身也可以作为朋友圈来源。
  uni.reLaunch({
    url: mainNavigation[0].url,
    fail: () => {
      error.value = '首页暂时无法打开，请重试。'
    },
    complete: () => {
      opening.value = false
    },
  })
}

function share() {
  if (props.full) emit('share')
  else uni.navigateTo({ url: '/pages/share/index?open=1' })
}
</script>
<template>
  <view class="brand-preview" :style="theme.variables">
    <view class="welcome">
      <view class="hero">
        <image class="pond" :src="d.hero" mode="aspectFill" />
        <view class="wordmark">鲤愿池</view>
        <view class="slogan">{{ d.slogan }}</view>
      </view>
      <view class="intro">{{ d.intro }}</view>
      <view class="directory">
        <view
          v-for="(feature, i) in d.items"
          :key="feature.name"
          class="feature"
          :role="browseOnly ? 'listitem' : 'button'"
          @click="!browseOnly && openSharedContentDestination(feature.key)"
        >
          <view class="medallion" :class="'color' + i"
            ><AppIcon :name="feature.icon" :size="43"
          /></view>
          <view class="feature-copy"
            ><view class="feature-title">{{ feature.name }}</view
            ><view class="muted">{{ feature.text }}</view></view
          >
          <AppIcon v-if="!browseOnly" name="chevron" :size="31" />
        </view>
      </view>
      <view v-if="!browseOnly" class="pair">
        <button class="action primary" @click="openHome">{{ d.home_label }}</button>
        <button class="action secondary" @click="share">
          <AppIcon name="send" :size="33" />分享
        </button>
      </view>
    </view>

    <view v-if="browseOnly" class="browse">点击微信的「前往小程序」继续浏览</view>
    <AppNotice v-if="error" :message="error" kind="error" />
  </view>
</template>
<style scoped>
.brand-preview {
  min-height: 100vh;
  background: var(--theme-canvas);
  color: var(--theme-ink);
  font-size: 28rpx;
  line-height: 1.5;
  --accent: #af462f;
  --solid: #bd4c34;
  --soft: #fff1e3;
  --green: #dff3eb;
  --lilac: #f1ebf9;
  --blue: #e8f2ff;
}
.action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9rpx;
  color: inherit;
  margin: 0;
  font: inherit;
  background: none;
  border: none;
  border-radius: 0;
  padding: 0;
  line-height: 1.4;
  min-height: 44px;
}
.action::after {
  border: 0;
}
.welcome {
  padding: 14rpx 30rpx 30rpx;
}
.hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  padding: 0 36rpx;
  height: 337rpx;
  overflow: hidden;
  border-radius: 34rpx;
  color: #793222;
  background: #ffecda;
}
.pond {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
}
.wordmark,
.slogan {
  position: relative;
}
.wordmark {
  font-family: 'Songti SC', STSong, serif;
  font-size: 70rpx;
  font-weight: 800;
  letter-spacing: 3rpx;
}
.slogan {
  font-size: 28rpx;
  font-weight: 600;
  line-height: 1.6;
  max-width: 330rpx;
  margin-top: 8rpx;
}
.intro {
  font-size: 30rpx;
  line-height: 1.7;
  margin: 30rpx 10rpx;
}
.directory {
  border: 1px solid var(--theme-line);
  background: var(--theme-surface);
  border-radius: 32rpx;
  padding: 0 28rpx;
  box-shadow: 0 8rpx 36rpx #633e1807;
}
.feature {
  display: flex;
  align-items: center;
  gap: 22rpx;
  min-height: 129rpx;
  padding: 21rpx 0;
  width: 100%;
  text-align: left;
}

.feature + .feature {
  border-top: 1px solid var(--theme-line);
}
.medallion {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: none;
  width: 77rpx;
  height: 77rpx;
  border-radius: 50%;
}
.color0 {
  background: var(--soft);
}
.color1 {
  background: var(--green);
}
.color2 {
  background: var(--blue);
}
.color3 {
  background: var(--lilac);
}
.feature-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.feature-title {
  font-size: 30rpx;
  font-weight: 650;
}
.muted {
  color: var(--theme-muted);
  font-weight: 400;
  font-size: 24rpx;
  line-height: 1.55;
}
.muted {
  margin-top: 3rpx;
}
.pair {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.pair {
  margin-top: 28rpx;
}
.primary,
.secondary {
  min-height: max(44px, 88rpx);
  padding: 10rpx 30rpx;
  background: var(--solid);
  font-weight: 650;
  border-radius: 24rpx;
  color: white;
  font-size: 29rpx;
}
.primary {
  flex: 1;
}
.secondary {
  background: var(--theme-surface);
  color: var(--theme-ink);
  border: 1px solid var(--theme-line);
}

.browse {
  text-align: center;
  padding: 15rpx 0;
  color: var(--theme-muted);
  font-size: 26rpx;
}
.feature,
.directory,
.hero,
.pair,
.action {
  box-sizing: border-box;
}
</style>

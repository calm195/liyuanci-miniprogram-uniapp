<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { useLogin } from '@/composables/use-login'
import { computed, ref } from 'vue'
import { campuses } from '@/types/wish'
import { dictionaryLabel } from '@/features/dictionaries/catalog'
import { openMainPage } from '@/utils/navigation'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import ProfileAvatar from '@/components/ProfileAvatar.vue'
import AppIcon from '@/components/AppIcon.vue'
import { useThemeStore, type ThemePreference } from '@/stores/theme'
import { useEntryStore } from '@/stores/entry'
import { useUserStore } from '@/stores/user'
import { useUnreadStore } from '@/stores/unread'
import { config } from '@/config'
import { clearGuideRecoveryAccount, guideLogoutWarning } from '@/utils/guide-recovery'
import type { VerificationState } from '@/types/api'

const { requestLogin } = useLogin()
const user = useUserStore()
const unread = useUnreadStore()
const theme = useThemeStore()
const themeOptions: { value: ThemePreference; label: string; description: string }[] = [
  { value: 'system', label: '跟随系统', description: '随设备外观自动切换' },
  { value: 'light', label: '浅色', description: '暖白底色，轻盈明亮' },
  { value: 'dark', label: '深色', description: '柔和暗色，适合夜间阅读' },
]
const appearanceOpen = ref(false)
const appearanceLabel = computed(
  () => themeOptions.find((item) => item.value === theme.preference)?.label,
)
const subtitle = computed(() => {
  if (!user.isLoggedIn) return user.expired ? '登录过期，重新登录' : '点击微信登录'
  if (!user.validated || user.user?.verification !== 'verified') return '个人资料与隐私'
  const code = user.user.identity_tags?.campus
  const campus = code && code !== 'any' ? campuses.find((item) => item.value === code)?.label : ''
  return campus
    ? `${user.label} · ${campus.endsWith('校区') ? campus : campus + '校区'}`
    : user.label
})
function setAppearance(value: ThemePreference) {
  theme.setMode(value)
  appearanceOpen.value = false
}
function openOwnWishes(state = '') {
  if (user.isLoggedIn)
    return openMainPage(
      `/pages/wishes/index?own=1${state ? `&state=${encodeURIComponent(state)}` : ''}`,
    )
  requestLogin(() => openOwnWishes(state))
}
function openProfile() {
  requestLogin(() => {
    uni.navigateTo({ url: '/pages/settings/index' })
  })
}
const canOpenVerification = computed(
  () => user.isLoggedIn && user.validated && user.user?.verification === 'unverified',
)
async function openVerification() {
  if (!canOpenVerification.value) return
  try {
    await uni.navigateTo({ url: '/pages/verification/index' })
  } catch {
    uni.$emit('app:notice', { message: '无法打开身份认证，请重试。', kind: 'error' })
  }
}
const entry = useEntryStore()
const states: VerificationState[] = ['unverified', 'pending', 'rejected', 'verified']
const wishStates = [
  { icon: 'clock', state: 'pending_review', label: '待审' },
  { icon: 'chat', state: 'matching', label: '配对中' },
  { icon: 'star', state: 'realized', label: '已实现' },
  { icon: 'gift', state: 'fulfilled', label: '已还愿' },
]
const groups = [
  [
    { label: '通知中心', icon: 'bell', url: '/pages/inbox/index' },
    { label: '我的评论', icon: 'chat', url: '/pages/comments/history' },
    { label: '评论身份', icon: 'card', url: '/pages/whispers/settings' },
    { label: '我的收藏', icon: 'star', url: '/pages/favorites/index' },
  ],
  [
    { label: '我的任务盒', icon: 'gift', url: '/pages/task-box/mine' },
    { label: '我的应愿', icon: 'send', url: '/pages/applications/index' },
    { label: '我的攻略', icon: 'book', url: '/pages/guides/mine' },
    { label: '我补充的课程信息', icon: 'edit', url: '/pages/resources/applications' },
    { label: '我的资料投稿', icon: 'layers', url: '/pages/events/mine?tab=resources' },
    { label: '包分配资料', icon: 'heart', url: '/pages/matchmaking/profile' },
    { label: '时光胶囊', icon: 'clock', url: '/pages/capsules/index' },
  ],
  [
    { label: '个人资料与隐私', icon: 'settings', url: '/pages/settings/index' },
    { label: '分享鲤愿池', icon: 'send', url: '/pages/share/index' },
    { label: '反馈建议', icon: 'chat', url: '/pages/feedback/index' },
    { label: '黑名单', icon: 'ban', url: '/pages/blacklist/index' },
    { label: '警告与申诉', icon: 'shield', url: '/pages/safety/index' },
    { label: '有些烦恼？来这看看', icon: 'leaf', url: '/pages/care/index' },
    { label: '账号注销', icon: 'logout', url: '/pages/deletion/index' },
  ],
]
// 认证业务状态只驱动一个入口，头像始终承接登录和个人资料。
const verificationCard = computed(() => {
  if (!user.isLoggedIn) return null
  if (!user.validated) return null
  switch (user.user?.verification) {
    case 'unverified':
      return { title: '完成身份认证', description: '解锁课程信息与更多校园服务', action: '去认证' }
    case 'pending':
      return {
        title: '身份认证审核中',
        description: '已提交学生资料，点击查看进度',
        action: '查看',
      }
    case 'rejected':
      return { title: '身份认证未通过', description: '查看原因并修改资料', action: '去修改' }
    default:
      return null
  }
})
function visitVerification() {
  if (!user.validated) return
  if (canOpenVerification.value) return openVerification()
  if (
    user.isLoggedIn &&
    (user.user?.verification === 'pending' || user.user?.verification === 'rejected')
  ) {
    return uni.navigateTo({ url: '/pages/verification/index' })
  }
}
async function refresh() {
  try {
    await user.refresh(true, true)
  } catch {
    /* 请求层统一提示，资格维持未校验状态。 */
  }
}
async function logout() {
  const owner = user.user?.id
  if (owner) {
    const choice = await uni.showModal({
      title: '退出登录？',
      content: guideLogoutWarning(owner)
        ? '此账号的攻略本地副本会清除。待核实的操作可能已到达服务端，请在此账号的我的攻略核对。'
        : '退出后保留账号和已发布的内容，下次可重新登录。',
      confirmText: '退出登录',
    })
    if (!choice.confirm || user.user?.id !== owner) return
  }
  try {
    await user.logout()
    uni.$emit?.('app:notice', { message: '已退出登录', kind: 'success' })
  } catch {
    /* 本地会话已清除，撤销失败由请求层提示。 */
  } finally {
    if (owner) {
      try {
        clearGuideRecoveryAccount(owner)
      } catch {
        uni.$emit?.('app:notice', {
          message: '攻略本地副本未清理完成，旧副本已停用。',
          kind: 'warning',
        })
      }
    }
  }
}
onShow(() => {
  void refresh()
})
onPullDownRefresh(async () => {
  try {
    await refresh()
  } finally {
    uni.stopPullDownRefresh()
  }
})
</script>
<template>
  <AppPage responsive-padding tab="mine" title="我的">
    <view class="profile-body" :class="{ night: theme.mode === 'dark' }">
      <view class="pond-header">
        <!-- 微信端用本地 image 加渐变蒙层，随内容滚动，不占用头像与工具按钮的点击区域。 -->
        <image
          class="pond-art"
          src="/static/illustrations/pond.jpg"
          mode="aspectFill"
          aria-hidden="true"
        />
        <view class="pond-fade" aria-hidden="true" />
        <button
          class="profile-details"
          hover-class="tap-feedback"
          :aria-label="user.isLoggedIn ? '打开个人资料与隐私' : '微信登录'"
          :loading="isPageActionPending('profile-open-details')"
          @click="runPageAction(openProfile, 'profile-open-details')"
        >
          <view class="profile-avatar">
            <ProfileAvatar :src="user.user?.avatar_url" :size="108" />
          </view>
          <view class="profile-identity">
            <text class="profile-name">{{
              user.user?.nickname || (user.isLoggedIn ? '一条热心的锦鲤' : '遇见你，真好')
            }}</text>
            <view class="profile-subtitle">
              <text>{{ subtitle }}</text>
              <image
                class="profile-arrow"
                src="/static/icons/chevron.svg"
                mode="aspectFit"
                aria-hidden="true"
              />
            </view>
          </view>
        </button>
        <view class="profile-tools">
          <button
            class="profile-tool"
            hover-class="tap-feedback"
            :loading="isPageActionPending('src-pages-profile-index.vue-action-1')"
            @click="
              runPageAction(() => entry.showGuide(true), 'src-pages-profile-index.vue-action-1')
            "
          >
            <image
              class="tool-icon book-icon"
              src="/static/icons/profile/manual.svg"
              aria-hidden="true"
            />
            功能使用说明
          </button>
          <button
            class="profile-tool"
            hover-class="tap-feedback"
            :aria-label="`选择外观，当前${appearanceLabel}`"
            @click="appearanceOpen = true"
          >
            <image
              class="tool-icon"
              :src="
                theme.mode === 'dark'
                  ? '/static/icons/profile/moon.svg'
                  : '/static/icons/profile/sun.svg'
              "
              aria-hidden="true"
            />
            {{ theme.mode === 'dark' ? '深色' : '浅色' }}
          </button>
        </view>
      </view>
      <AutomaticRead
        :enabled="user.isLoggedIn && !user.validated"
        :busy="user.busy"
        @read="refresh()"
      />
      <text v-if="user.isLoggedIn && !user.validated" class="ui-state">身份资格待校验</text>
      <button
        v-if="verificationCard"
        class="profile-verification"
        hover-class="tap-feedback"
        :loading="isPageActionPending('profile-open-verification')"
        @click="runPageAction(visitVerification, 'profile-open-verification')"
      >
        <view class="verification-seal"
          ><image class="seal-icon" src="/static/icons/profile/shieldcheck.svg" aria-hidden="true"
        /></view>
        <view class="verification-copy">
          <text class="verification-title">{{ verificationCard.title }}</text>
          <text class="verification-hint">{{ verificationCard.description }}</text>
        </view>
        <text class="verification-action">{{ verificationCard.action }}</text>
      </button>
      <navigator v-if="user.user?.penalty_notice" url="/pages/safety/index" class="profile-alert">{{
        user.user.penalty_notice
      }}</navigator>
      <view class="profile-card profile-wishes">
        <view class="wish-heading">
          <text class="wish-title">我的心愿</text>
          <button
            class="wish-all"
            hover-class="tap-feedback"
            :loading="isPageActionPending('profile-wishes-all')"
            @click="runPageAction(() => openOwnWishes(), 'profile-wishes-all')"
          >
            查看全部<image
              class="profile-arrow"
              src="/static/icons/chevron.svg"
              aria-hidden="true"
            />
          </button>
        </view>
        <view class="wish-states">
          <button
            v-for="item in wishStates"
            :key="item.state"
            class="wish-state"
            hover-class="tap-feedback"
            :loading="isPageActionPending('profile-wishes-' + item.state)"
            @click="runPageAction(() => openOwnWishes(item.state), 'profile-wishes-' + item.state)"
          >
            <image
              class="wish-icon"
              :src="`/static/icons/profile/${item.icon}.svg`"
              aria-hidden="true"
            />
            <text>{{
              dictionaryLabel('wish_state', item.state, item.label).replace(/(?:的)?心愿$/, '')
            }}</text>
          </button>
        </view>
      </view>
      <view v-for="(group, index) in groups" :key="index" class="profile-card profile-menu-panel">
        <navigator
          v-for="item in group"
          :key="item.url"
          :url="item.url"
          class="profile-item"
          hover-class="tap-feedback"
        >
          <image
            class="menu-icon"
            :src="`/static/icons/profile/${item.icon}.svg`"
            aria-hidden="true"
          />
          <text class="profile-item-name">{{ item.label }}</text>
          <text
            v-if="item.url === '/pages/inbox/index' && unread.label"
            class="notification-badge"
            :aria-label="`${unread.count}条未读通知`"
            >{{ unread.label }}</text
          >
          <image class="menu-arrow" src="/static/icons/chevron.svg" aria-hidden="true" />
        </navigator>
      </view>
      <button
        v-if="user.isLoggedIn"
        class="profile-logout"
        :disabled="user.busy"
        :loading="isPageActionPending('pages-profile-index-button-2')"
        @click="runPageAction(() => logout(), 'pages-profile-index-button-2')"
      >
        退出登录
      </button>
    </view>
    <view v-if="config.useMock" class="ui-section"
      ><text class="ui-text-reset notice">合成演示 · 不发送 API</text
      ><button
        v-for="state in states"
        :key="state"
        class="ui-button"
        :loading="isPageActionPending('pages-profile-index-button-3' + ':' + state)"
        @click="
          runPageAction(() => user.simulate(state), 'pages-profile-index-button-3' + ':' + state)
        "
      >
        {{ state }}
      </button></view
    >
    <view v-if="appearanceOpen" class="appearance-shade" @click="appearanceOpen = false"
      ><view class="appearance-panel" role="dialog" aria-label="选择外观" @click.stop
        ><view class="appearance-heading"
          ><text class="ui-section-title">选择外观</text
          ><button
            class="appearance-close"
            aria-label="关闭外观选择"
            @click="appearanceOpen = false"
          >
            ×
          </button></view
        ><text class="ui-copy appearance-description">选择适合你的阅读方式。</text
        ><button
          v-for="option in themeOptions"
          :key="option.value"
          class="appearance-option"
          :class="{ selected: theme.preference === option.value }"
          :aria-pressed="theme.preference === option.value"
          @click="setAppearance(option.value)"
        >
          <view class="appearance-swatch" :class="option.value"
            ><AppIcon name="sun" :size="34" /></view
          ><view class="appearance-copy"
            ><text class="appearance-label">{{ option.label }}</text
            ><text class="appearance-hint">{{ option.description }}</text></view
          ><AppIcon
            v-if="theme.preference === option.value"
            name="check"
            :size="32"
          /></button></view
    ></view>
  </AppPage>
</template>

<style scoped>
.appearance-shade {
  position: fixed;
  inset: 0;
  z-index: 1000;
  padding: 40rpx;
  background: rgba(9, 29, 61, 0.36);
  display: flex;
  align-items: center;
  justify-content: center;
}
.appearance-panel {
  width: 100%;
  max-width: 680rpx;
  padding: 36rpx;
  border-radius: 32rpx;
  background: var(--theme-surface);
  box-shadow: 0 24rpx 80rpx #091d3d25;
}
.appearance-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 20rpx;
}
.appearance-heading .appearance-close {
  width: 56rpx;
  height: 56rpx;
  min-height: 56rpx;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 40rpx;
  line-height: 56rpx;
}
.appearance-description {
  margin: 8rpx 0 28rpx !important;
  color: var(--theme-muted);
  font-size: 24rpx;
}
.appearance-panel .appearance-option {
  display: flex;
  align-items: center;
  gap: 20rpx;
  width: 100%;
  margin: 16rpx 0 0;
  padding: 22rpx 20rpx;
  border: 2rpx solid var(--theme-line);
  border-radius: 22rpx;
  background: var(--theme-canvas);
  text-align: left;
  line-height: 1.5;
}
.appearance-panel .appearance-option.selected {
  border-color: var(--theme-teal);
  background: var(--theme-mint);
}
.appearance-swatch {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 64rpx;
  height: 64rpx;
  border-radius: 16rpx;
  background: #fcfaf7;
}
.appearance-swatch.dark {
  background: #253b57;
}
.appearance-swatch.system {
  background: linear-gradient(90deg, #fcfaf7 50%, #253b57 50%);
}
.appearance-copy {
  flex: 1;
  min-width: 0;
}
.appearance-label {
  display: block;
  margin: 0;
  font-size: 28rpx;
  font-weight: 600;
}
.appearance-hint {
  display: block;
  margin: 4rpx 0 0;
  color: var(--theme-muted);
  font-size: 22rpx;
}

.profile-body {
  padding: 0 14px;
  line-height: 1.45;
}
.profile-body text {
  margin: 0;
}
.profile-body button {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font-size: inherit;
  line-height: inherit;
}
.pond-header {
  position: relative;
  margin: 0 -14px;
  padding: 22px 20px 7px;
  overflow: hidden;
  background: var(--profile-paper);
}
.pond-art,
.pond-fade {
  pointer-events: none;
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.pond-art {
  height: calc(100% - 1px);
}
.pond-fade {
  background: linear-gradient(
    to bottom,
    #fff1e2,
    rgba(255, 241, 226, 0) 28%,
    rgba(248, 247, 244, 0) 64%,
    var(--profile-paper) 99%
  );
}
.night .pond-fade {
  background:
    linear-gradient(
      to bottom,
      #1b2735,
      rgba(18, 34, 55, 0.48) 30%,
      rgba(23, 38, 57, 0.7) 62%,
      var(--profile-paper) 99%
    ),
    linear-gradient(90deg, rgba(16, 34, 56, 0.88), transparent);
}
.profile-body .profile-details {
  position: relative;
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  text-align: left;
  padding-bottom: 20px;
}
.profile-avatar {
  flex: none;
  width: 120rpx;
  height: 120rpx;
  border: 6rpx solid white;
  background: white;
  border-radius: 50%;
  box-shadow: 0 2px 11px rgba(90, 41, 15, 0.11);
}
.profile-identity {
  min-width: 0;
  max-width: 44%;
}
.profile-name,
.profile-subtitle text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.profile-name {
  font-size: 21px;
  font-weight: 700;
  letter-spacing: 0.4px;
}
.profile-subtitle {
  display: flex;
  align-items: center;
  gap: 3px;
  margin-top: 3px;
  font-size: 12px;
}
.profile-arrow {
  flex: none;
  width: 14px;
  height: 14px;
}
.profile-tools {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 0 -4px;
}
.profile-tools .profile-tool {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 35px;
  padding: 7px 11px;
  background: var(--profile-glass);
  box-shadow: 0 1px 3px rgba(107, 85, 61, 0.04);
  border-radius: 22px;
  font-size: 13px;
  font-weight: 550;
}
.tool-icon {
  width: 17px;
  height: 17px;
}
.profile-body .profile-verification {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  margin: 5px 0 12px;
  min-height: 71px;
  padding: 14px;
  border-radius: 18px;
  text-align: left;
  color: white;
  background: linear-gradient(120deg, #086865, #147f7e 68%, #168b85);
  box-shadow: 0 5px 14px rgba(30, 122, 112, 0.08);
}
.verification-seal {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.13);
}
.seal-icon {
  width: 24px;
  height: 24px;
}
.verification-copy {
  flex: 1;
  min-width: 0;
}
.verification-title {
  font-size: 15px;
  font-weight: 650;
}
.verification-copy .verification-hint {
  margin-top: 3px;
  color: #d5f9f0;
  font-size: 11.5px;
}
.verification-action {
  flex: none;
  padding: 7px 12px;
  border-radius: 22px;
  color: #0a706e;
  background: white;
  font-size: 13px;
  font-weight: 650;
}
.profile-body .profile-alert {
  margin: 9px 0;
  padding: 12px 16px;
  border-radius: 14px;
  background: var(--theme-warning);
  color: var(--theme-warning-ink);
}
.profile-card {
  color: var(--profile-ink);
  background: var(--profile-surface);
  border-radius: 18px;
  box-shadow: 0 1px 2px rgba(35, 58, 71, 0.065);
  overflow: hidden;
}
.profile-wishes {
  margin-top: 9px;
  padding: 15px 16px 13px;
}
.wish-heading,
.wish-heading .wish-all {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.wish-title {
  font-size: 16px;
  font-weight: 650;
}
.wish-heading .wish-all {
  color: var(--profile-muted);
  margin: -10px -6px;
  padding: 10px 6px;
  font-size: 12px;
}
.wish-states {
  margin-top: 13px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.wish-states .wish-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  width: 100%;
}
.wish-icon {
  width: 23px;
  height: 23px;
}
.profile-menu-panel {
  margin-top: 12px;
  padding: 3px 16px;
}
.profile-menu-panel .profile-item {
  margin: 0;
  color: var(--profile-ink);
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 49px;
  font-size: 14px;
  font-weight: 550;
}
.profile-item + .profile-item::before {
  content: '';
  position: absolute;
  height: 1px;
  top: 0;
  left: 32px;
  right: 0;
  background: var(--profile-line);
}
.profile-item-name {
  flex: 1;
  min-width: 0;
}
.menu-icon {
  width: 20px;
  height: 20px;
  flex: none;
}
.menu-arrow {
  width: 16px;
  height: 16px;
  opacity: 0.65;
  flex: none;
}
.night .book-icon {
  filter: brightness(0) invert(1);
}
.night .menu-icon,
.night .wish-icon,
.night .profile-arrow,
.night .menu-arrow {
  filter: brightness(1.7) saturate(0.75);
}
.notification-badge {
  min-width: 18px;
  padding: 1px 4px;
  border-radius: 12px;
  background: #e64c3b;
  color: white;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
}
.profile-body .profile-logout {
  width: 100%;
  min-height: 44px;
  margin-top: 12px;
  border-radius: 14px;
  color: var(--theme-teal);
  background: var(--profile-surface);
  font-weight: 600;
  font-size: 15px;
}
@media (max-width: 360px) {
  .profile-body .profile-verification {
    gap: 7px;
    padding: 12px 9px;
  }
  .verification-copy .verification-hint {
    font-size: 11px;
  }
  .verification-action {
    padding: 7px 9px;
  }
  .profile-name {
    font-size: 19px;
  }
}
</style>

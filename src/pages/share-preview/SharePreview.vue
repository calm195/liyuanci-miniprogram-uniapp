<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import AppSheet from '@/components/AppSheet.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppNoticeHost from '@/components/AppNoticeHost.vue'
import TaskBoxSummary from '@/components/TaskBoxSummary.vue'
import { createNoticeQueue, type NoticeItem } from '@/utils/notices'

// 仅评审时由外框注入合成样例和预览图。没有业务路由、账号、相册或消息访问。
type Example = {
  kind: string
  name: string
  label: string
  state: string
  title: string
  body?: string
  intro?: string
  slogan?: string
  items?: { name: string; text: string; icon: string }[]
  meta?: string[]
  reward?: string
  time?: string
  topic?: string
  notice?: string
  invite: string
}
const props = defineProps<{
  item: Example
  view: string
  poster: string
  cover: string
  friendTitle: string
}>()
const emit = defineEmits<{ change: [view: string]; reset: []; save: []; jump: [label: string] }>()
const d = computed(() => props.item)
const k = computed(() => d.value.kind)
const status = computed(() => d.value.state)
const isBrand = computed(() => k.value === 'brand')
const isBox = computed(() => k.value === 'box')
const browsing = computed(() => props.view === 'timeline')
const receiving = computed(() => ['friend', 'timeline', 'scan'].includes(props.view))
const ready = computed(() => !['invalid', 'loading', 'failed'].includes(status.value))
const restricted = computed(() => !isBrand.value && k.value !== 'guide' && status.value === 'guest')
const title = computed(() =>
  isBrand.value ? '鲤愿池' : k.value === 'wish' || isBox.value ? '心愿详情' : d.value.name + '详情',
)
const modal = ref('')
const messages = ref<NoticeItem[]>([])
const notices = createNoticeQueue((v) => {
  messages.value = v
})
onUnmounted(notices.clear)
watch(
  () => [props.view, props.item],
  () => {
    modal.value = ''
    notices.clear()
  },
)
function share() {
  if (browsing.value) return notices.show('请通过微信的「前往小程序」继续。')
  if (restricted.value) {
    modal.value = 'guest'
    return
  }
  emit('change', 'share')
}
function send() {
  if (status.value === 'denied') {
    modal.value = 'denied'
    return
  }
  emit('save')
}
function navigate(label: string) {
  if (browsing.value) return notices.show('请通过微信的「前往小程序」继续。')
  emit('jump', label)
}
const boxData = {
  task_count: 6,
  completed_count: 2,
  card_kinds: ['去看点新的', '好好照顾自己', '给你一点好运', '学点新东西', '试一次没试过的'],
}
</script>

<template>
  <view class="preview">
    <view class="nav">
      <button
        v-if="view !== 'detail' && !browsing"
        class="back"
        aria-label="返回详情"
        @click="emit('change', 'detail')"
      >
        ‹
      </button>
      <text>{{ title }}</text
      ><view class="capsule">•••<text>◉</text></view>
    </view>
    <scroll-view scroll-y class="screen">
      <view v-if="!ready" class="state">
        <template v-if="status === 'loading'">
          <view class="skeleton" /><view class="skeleton stub" /><view
            class="skeleton stub small"
          />
          <text>正在读取公开内容…</text>
        </template>
        <template v-else>
          <image class="koi" src="/static/illustrations/profile-koi.png" mode="aspectFit" />
          <view class="section-name">{{
            status === 'invalid' ? '这条内容暂时无法查看' : '暂时没有加载成功'
          }}</view>
          <view>{{
            status === 'invalid' ? '原内容可能已撤回、到期或不再公开。' : '请检查网络连接后再试。'
          }}</view>
          <button v-if="status === 'failed'" class="primary" @click="emit('reset')">重试</button>
          <button v-if="!browsing" class="secondary" @click="navigate(d.label)">
            去{{ d.label }}看看
          </button>
        </template>
      </view>
      <view v-else-if="isBrand" class="welcome">
        <view class="hero">
          <image class="pond" src="/static/illustrations/pond.jpg" mode="aspectFill" />
          <view class="wordmark">鲤愿池</view>
          <view class="slogan">{{ d.slogan }}</view>
        </view>
        <view class="intro">{{ d.intro }}</view>
        <view class="directory">
          <view
            v-for="(feature, i) in d.items"
            :key="feature.name"
            class="feature"
            :role="browsing ? 'listitem' : 'button'"
            @click="!browsing && navigate(feature.name)"
          >
            <view class="medallion" :class="'color' + i"
              ><AppIcon :name="feature.icon" :size="43"
            /></view>
            <view class="feature-copy"
              ><view class="feature-title">{{ feature.name }}</view
              ><view class="muted">{{ feature.text }}</view></view
            >
            <AppIcon v-if="!browsing" name="chevron" :size="31" />
          </view>
        </view>
        <view v-if="!browsing" class="pair">
          <button class="primary" @click="navigate('首页')">进入鲤愿池</button>
          <button class="secondary" @click="share"><AppIcon name="send" :size="33" />分享</button>
        </view>
      </view>
      <view v-else class="reading">
        <view v-if="receiving && !browsing" class="trail">
          <button @click="navigate(d.label)">
            <AppIcon
              :name="k === 'guide' ? 'book' : k === 'whisper' ? 'chat' : 'fish'"
              :size="33"
            />逛逛{{ d.label }} <text>›</text>
          </button>
          <button @click="navigate('首页')"><AppIcon name="home" :size="32" />返回首页</button>
        </view>
        <view class="article">
          <view class="byline"
            ><image class="avatar" src="/static/illustrations/profile-koi.png" mode="aspectFit" />
            <view
              >{{ k === 'whisper' ? '匿名' : isBox ? 'momo' : k === 'guide' ? '南风' : '匿名同学'
              }}<view class="time">{{
                isBox ? '5 月 11 日' : k === 'story' ? '11 月 15 日' : '12 月 3 日'
              }}</view></view
            >
            <view class="category">{{ d.name }}</view>
          </view>
          <view class="headline">{{ d.title }}</view>
          <image
            v-if="k === 'guide' && status !== 'empty'"
            class="article-art"
            src="/static/illustrations/pavilion.png"
            mode="aspectFill"
          />
          <view class="copy">{{ d.body }}</view>
          <view v-if="d.notice" class="warning">{{ d.notice }}</view>
          <view v-if="d.topic" class="topic">{{ d.topic }}</view>
          <TaskBoxSummary
            v-if="isBox"
            :data="boxData"
            :opened="status === 'opened'"
            name="我的任务盒"
            opens-at="2026-05-18T20:00:00+08:00"
          />
          <view v-if="d.meta?.length" class="info"
            >{{ d.meta.join(' · ') }}{{ d.reward ? '  报答 · ' + d.reward : '' }}</view
          >
          <view v-if="d.time" class="info"
            >{{ d.time }}{{ status === 'paused' ? ' · 已停收' : '' }}</view
          >
          <view v-if="status !== 'empty' && k !== 'story'" class="stats">
            <view
              ><AppIcon :name="k === 'whisper' ? 'heart' : 'thumb-up'" :size="26" />{{
                k === 'whisper' ? '抱抱 12' : '点赞 8'
              }}</view
            >
            <view v-if="k === 'wish'"><AppIcon name="heart" :size="26" />应愿 2</view>
            <view
              ><AppIcon :name="isBox ? 'gift' : 'chat'" :size="26" />{{
                isBox ? '任务卡 6' : '评论 0'
              }}</view
            >
            <view v-if="k !== 'guide'"><AppIcon name="eye" :size="26" />浏览 48</view>
          </view>
          <view v-if="k === 'wish'" class="pair">
            <button class="secondary" @click="navigate('收藏')">收藏</button>
            <button class="primary" @click="navigate('应愿申请')">我来应愿</button>
          </view>
          <view v-if="!(receiving && k === 'story')" class="actions">
            <button v-if="isBox" class="secondary" @click="navigate('收藏')">
              <AppIcon name="star" :size="30" />收藏
            </button>
            <button :class="isBox ? 'secondary' : ''" class="share" @click="share">
              <AppIcon name="send" :size="32" />{{
                isBox || k === 'wish' ? '分享心愿' : k === 'story' ? '分享故事' : '分享'
              }}
            </button>
            <button v-if="k === 'wish'" @click="navigate('公开评论')">查看评论</button>
            <button v-if="k !== 'story' && !isBox" @click="navigate('更多操作')">更多操作</button>
          </view>
          <view v-if="isBox" class="actions"
            ><button @click="navigate('活动规则')">活动规则</button
            ><button @click="navigate('更多操作')">更多操作</button></view
          >
        </view>
        <button
          v-if="isBox && !['paused', 'opened'].includes(status)"
          class="primary"
          @click="navigate('挂一张任务卡')"
        >
          挂一张任务卡
        </button>
      </view>
      <view v-if="browsing" class="browse">点击微信的「前往小程序」继续浏览</view>
    </scroll-view>
    <AppSheet
      v-if="view === 'share' && ready"
      :title="isBrand ? '分享鲤愿池' : '分享' + d.name"
      @close="emit('change', 'detail')"
    >
      <view class="share-summary">
        <image :src="cover" class="mini-cover" mode="aspectFill" />
        <view class="card-text"
          ><view class="feature-title clamp">{{ friendTitle }}</view>
          <view class="muted">{{ d.time || '微信好友卡片' }}</view></view
        >
      </view>
      <button class="option" @click="modal = 'friend'">
        <view class="medallion color1"><AppIcon name="send" :size="40" /></view>
        <view class="option-text"
          ><view>转发给好友</view><view class="muted">发送可直接打开的小程序卡片</view></view
        >
        <AppIcon name="chevron" :size="32" />
      </button>
      <button v-if="status !== 'disabled'" class="option" @click="emit('change', 'poster')">
        <view class="medallion color0"><AppIcon name="gift" :size="40" /></view>
        <view class="option-text"
          ><view>生成分享海报</view
          ><view class="muted">带小程序码的图片，可直接转发或保存</view></view
        >
        <AppIcon name="chevron" :size="32" />
      </button>
      <view v-if="k !== 'whisper'" class="footnote">分享到朋友圈，请使用微信右上角菜单。</view>
    </AppSheet>
    <view v-if="view === 'poster' && ready" class="poster-view">
      <view class="preview-head"
        ><button aria-label="关闭海报" @click="emit('change', 'share')">×</button>分享海报</view
      >
      <view v-if="status === 'code'" class="broken">
        <view class="section-name">小程序码暂时不可用</view>
        <view>海报还未生成，可以重试或改发好友卡片。</view>
        <button class="primary" @click="emit('reset')">重新生成</button>
        <button class="secondary" @click="emit('change', 'share')">返回分享选项</button>
      </view>
      <view v-else-if="status === 'preparing' || !poster" class="broken">
        <view class="section-name">正在生成海报…</view>
        <view>正在核对公开内容和小程序码。</view>
        <button class="secondary" @click="emit('change', 'share')">取消</button>
      </view>
      <template v-else>
        <image class="large" mode="aspectFit" :src="poster" />
        <view class="caution">图片可能被保留，转发前请核对内容。</view>
        <view class="pair">
          <button class="secondary" @click="send">保存图片</button>
          <button class="primary" @click="modal = 'poster'">转发图片</button>
        </view>
      </template>
    </view>
    <AppSheet
      v-if="modal"
      :title="
        modal === 'guest' ? '登录鲤愿池' : modal === 'denied' ? '未获得相册权限' : '微信操作演示'
      "
      @close="modal = ''"
    >
      <view v-if="modal === 'denied'" class="modal-copy"
        >图片未保存。可在设置中开启相册权限，也可以直接转发图片。</view
      >
      <view v-else-if="restricted" class="modal-copy"
        >继续后，将重新核对这条内容是否仍可公开分享。</view
      >
      <view v-else class="modal-copy"
        >{{
          modal === 'poster'
            ? '将同一张海报交给微信图片菜单，无需先存相册。'
            : '在微信里选择好友或群聊，发送小程序卡片。'
        }}本次演示不会发送消息。</view
      >
      <button
        class="primary"
        @click="
          modal === 'denied'
            ? (modal = 'poster')
            : restricted
              ? emit('reset')
              : emit('change', modal === 'poster' ? 'scan' : 'friend')
        "
      >
        {{
          modal === 'denied'
            ? '直接转发图片'
            : restricted
              ? '模拟登录并继续'
              : modal === 'poster'
                ? '模拟对方识别海报'
                : '模拟好友打开卡片'
        }}
      </button>
      <button class="cancel" @click="modal = ''">取消</button>
    </AppSheet>
    <AppNoticeHost :items="messages" @dismiss="notices.dismiss" />
  </view>
</template>

<style scoped lang="scss">
.preview {
  height: 100%;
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
button {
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
button::after {
  border: 0;
}
.nav,
.preview-head {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  height: 48px;
  font-size: 16px;
  font-weight: 650;
}
.back,
.preview-head button {
  position: absolute;
  left: 6px;
  width: 44px;
  font-size: 28px;
  font-weight: 400;
}
.capsule {
  display: flex;
  align-items: center;
  gap: 9px;
  border: 1px solid var(--theme-line);
  border-radius: 18px;
  padding: 4px 10px;
  position: absolute;
  right: 10px;
  font-size: 13px;
  letter-spacing: 1px;
}
.capsule text {
  border-left: 1px solid var(--theme-line);
  padding-left: 9px;
}
.screen {
  height: calc(100% - 48px);
}
.welcome,
.reading {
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
  inset: 0;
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
.directory,
.article {
  border: 1px solid var(--theme-line);
  background: var(--theme-surface);
  border-radius: 32rpx;
  padding: 0 28rpx;
  box-shadow: 0 8rpx 36rpx #633e1807;
}
.feature,
.option,
.share-summary {
  display: flex;
  align-items: center;
  gap: 22rpx;
  min-height: 124rpx;
  padding: 21rpx 0;
  width: 100%;
  text-align: left;
}
.feature[role='button'] {
  cursor: pointer;
}
.feature + .feature,
.option + .option {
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
.feature-copy,
.option-text,
.card-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.feature-title,
.option-text {
  font-size: 30rpx;
  font-weight: 650;
}
.muted,
.info,
.time,
.footnote {
  color: var(--theme-muted);
  font-weight: 400;
  font-size: 24rpx;
  line-height: 1.55;
}
.muted {
  margin-top: 3rpx;
}
.pair,
.actions,
.byline,
.stats,
.trail,
.stats > div,
.stats > view {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.pair,
.reading > .primary {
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
.trail {
  margin-bottom: 12rpx;
  color: var(--theme-teal);
  font-weight: 600;
  padding: 0 6rpx;
  font-size: 26rpx;
}
.article {
  padding: 30rpx;
}
.byline {
  justify-content: flex-start;
  font-size: 27rpx;
  font-weight: 650;
}
.avatar {
  width: 76rpx;
  height: 76rpx;
  border-radius: 50%;
}
.category {
  margin-left: auto;
  color: var(--accent);
  font-size: 24rpx;
}
.headline {
  font-size: 42rpx;
  font-weight: 750;
  line-height: 1.45;
  margin: 24rpx 0 18rpx;
  overflow-wrap: anywhere;
}
.copy,
.modal-copy {
  line-height: 1.8;
  margin-bottom: 22rpx;
  overflow-wrap: anywhere;
}
.modal-copy {
  margin: 32rpx 0;
}
.article-art {
  width: 100%;
  height: 283rpx;
  border-radius: 20rpx;
  margin-bottom: 16rpx;
}
.topic,
.warning {
  font-weight: 650;
  color: var(--accent);
  font-size: 26rpx;
  margin-bottom: 24rpx;
}
.info {
  margin-top: 14rpx;
}
.stats {
  font-size: 23rpx;
  color: var(--theme-muted);
  margin: 23rpx 0;
  padding-top: 22rpx;
  border-top: 1px solid var(--theme-line);
  flex-wrap: wrap;
}
.stats > div,
.stats > view {
  gap: 6rpx;
}
.reading > .primary,
.article .pair button,
.actions .secondary,
.cancel,
.modal-copy + .primary {
  flex: 1;
  width: 100%;
}
.actions {
  color: var(--theme-teal);
  font-size: 26rpx;
  font-weight: 600;
  margin-top: 13rpx;
}
.actions .share.secondary {
  flex: 1.5;
}
.share-summary {
  background: var(--theme-canvas);
  padding: 18rpx;
  border-radius: 24rpx;
  margin: 28rpx 0 6rpx;
  min-height: 0;
}
.mini-cover {
  width: 160rpx;
  height: 128rpx;
  border-radius: 15rpx;
  flex: none;
}
.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.footnote,
.browse {
  padding: 15rpx 0;
  text-align: center;
}
.browse {
  color: var(--theme-muted);
  font-size: 26rpx;
}
.poster-view {
  background: #16211f;
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  color: #fff;
  z-index: 1800;
  padding: 0 30rpx 36rpx;
}
.preview-head,
.poster-view .pair {
  width: 100%;
  flex: none;
}
.large {
  flex: 1;
  min-height: 0;
  width: 100%;
  margin-top: 18rpx;
}
.caution {
  margin-top: 24rpx;
  color: #e5e9e7;
  font-size: 24rpx;
}
.poster-view .secondary {
  border-color: #ffffff4d;
  background: transparent;
  color: white;
  flex: 0.65;
}
.state,
.broken {
  padding: 100rpx 40rpx;
  text-align: center;
  color: var(--theme-muted);
  font-size: 26rpx;
}
.koi {
  width: 150rpx;
  height: 150rpx;
}
.section-name {
  font-size: 36rpx;
  font-weight: 700;
  margin: 30rpx auto 12rpx;
  color: var(--theme-ink);
}
.broken,
.broken .section-name {
  color: white;
}
.state button,
.broken button {
  width: 100%;
  margin-top: 24rpx;
}
.skeleton {
  height: 300rpx;
  background: var(--theme-line);
  border-radius: 30rpx;
  margin-bottom: 24rpx;
}
.stub {
  height: 36rpx;
}
.small {
  width: 65%;
}
</style>

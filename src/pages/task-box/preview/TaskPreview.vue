<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import AppSheet from '@/components/AppSheet.vue'
import AppNoticeHost from '@/components/AppNoticeHost.vue'
import { createNoticeQueue, type NoticeItem } from '@/utils/notices'
import { campaigns, samples, published, kinds, type Card, type Wish, type Scene } from './samples'
import HomeCover from './HomeCover.vue'
import WishPlaza from './WishPlaza.vue'
import PostDetail from './PostDetail.vue'
import CardList from './CardList.vue'
import TaskEditor from './TaskEditor.vue'

const props = defineProps<{ scene: Scene; sample: keyof typeof campaigns; systemTop?: number }>()
const emit = defineEmits<{ change: [page: string, role: string, opened: boolean] }>()
type Page = 'home' | 'detail' | 'plaza' | 'start' | 'hang' | 'cards' | 'pending'
type Panel = 'share' | 'more' | 'rules' | 'mine' | 'withdraw' | 'review' | 'compose' | 'other' | ''
const page = ref<Page>('home')
const stack = ref<{ page: Page; index: number; scroll: number }[]>([])
const campaign = computed(() => campaigns[props.sample])
const wishes = ref(samples(campaign.value))
const index = ref(0)
const current = computed(() => wishes.value[index.value])
const launched = ref(true)
const friend = ref(false)
const own = computed(() => (friend.value || !launched.value ? undefined : wishes.value[0]))
const owner = computed(() => own.value === current.value)
const cards = computed(() => published(current.value))
// 朋友的私稿与样例愿主分开，切回愿主不展示朋友记录。
const personal = computed(() =>
  current.value.list.filter((c) => c.sender === (friend.value ? 'friend' : 'self')),
)
const editing = ref<Card>()
const reviewing = ref<Card>()
const draft = ref<Wish>()
const revision = ref(0)
const panel = ref<Panel>('')
const message = ref('')
const remaining = ref(0)
const opened = computed(() => remaining.value === 0)
const notices = ref<NoticeItem[]>([])
const queue = createNoticeQueue((items) => (notices.value = items))
watch(panel, (value) => {
  if (value) queue.clear()
})
const mode = ref<'normal' | 'loading' | 'failed'>('normal')
const twin = ref(false)
const mixed = ref(false)
const showPlaza = computed(
  () => page.value === 'plaza' || stack.value.some((item) => item.page === 'plaza'),
)
let tick: ReturnType<typeof globalThis.setInterval>
let scroll = 0
function recordScroll(y: number) {
  scroll = y
}
function position(y = 0) {
  nextTick(() => uni.pageScrollTo({ scrollTop: y, duration: 0 }))
}
function reset() {
  queue.clear()
  revision.value++
  draft.value = undefined
  reviewing.value = undefined
  stack.value = []
  panel.value = ''
  wishes.value = samples(campaign.value)
  index.value = 0
  editing.value = undefined
  const s = props.scene
  remaining.value = campaign.value.remaining
  const deadline = Date.now() + remaining.value * 1000
  globalThis.clearInterval(tick)
  tick = globalThis.setInterval(() => {
    if (remaining.value) remaining.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  }, 1000)
  if (s === 'opened') remaining.value = 0
  mode.value = s === 'loading' || s === 'failed' ? s : 'normal'
  launched.value = s !== 'home'
  friend.value = ['hang', 'visitor', 'pair', 'plaza', 'mixed'].includes(s)
  twin.value = s === 'pair'
  mixed.value = s === 'mixed'
  if (s === 'empty') current.value.list = []
  if (s === 'long') {
    current.value.title = '想请大家给不太勇敢的我出一道能在春天里慢慢完成、不需要花很多钱的小题目'
    current.value.text = current.value.text.repeat(4)
    current.value.list[0].name = '在湖边散步时遇见了一只喜欢晒太阳的小猫咪'.repeat(2)
  }
  page.value = ['home', 'progress', 'loading', 'failed'].includes(s)
    ? 'home'
    : twin.value || s === 'plaza' || mixed.value
      ? 'plaza'
      : s === 'sealed'
        ? 'cards'
        : s === 'hang'
          ? 'hang'
          : 'detail'
  position()
}
watch([() => props.scene, campaign], reset, { immediate: true })
onUnmounted(() => {
  globalThis.clearInterval(tick)
  queue.clear()
})
const titles = computed(() => ({
  home: '鲤愿池',
  detail: '心愿详情',
  plaza: '心愿池',
  start: '发起任务盒',
  hang: campaign.value.cardName,
  cards: '任务卡',
  pending: '我的任务盒',
}))
watch(
  [page, owner, friend, opened, campaign],
  () =>
    emit(
      'change',
      titles.value[page.value],
      friend.value ? '来访朋友' : owner.value ? '愿主' : '发起人',
      opened.value,
    ),
  { immediate: true },
)
function go(target: Page, idx = index.value) {
  stack.value.push({ page: page.value, index: index.value, scroll })
  panel.value = ''
  index.value = idx
  page.value = target
  position()
}
function back() {
  if (panel.value) {
    panel.value = ''
    return
  }
  const last = stack.value.pop()
  page.value = last?.page ?? (page.value === 'hang' || page.value === 'cards' ? 'detail' : 'home')
  index.value = last?.index ?? (page.value === 'home' ? 0 : index.value)
  if (page.value === 'home') friend.value = false
  position(last?.scroll)
}
function home() {
  panel.value = ''
  stack.value = []
  index.value = 0
  friend.value = false
  page.value = 'home'
  position()
}
function enter() {
  if (!launched.value && opened.value) return browse()
  go(launched.value ? 'detail' : draft.value ? 'pending' : 'start', 0)
}
function browse() {
  twin.value = false
  mixed.value = true
  go('plaza')
}
function pick(idx: number) {
  if (idx >= 0 && idx < wishes.value.length) go('detail', idx)
}
function changeRole() {
  if (!['cards', 'detail'].includes(page.value)) return hint('请在任务盒详情切换视角')
  panel.value = ''
  friend.value = !friend.value
  stack.value = []
  page.value = 'detail'
  position()
}
function reveal() {
  if (['hang', 'start', 'pending'].includes(page.value)) return hint('请先返回任务盒再开盒')
  if (!remaining.value) return
  remaining.value = 0
  panel.value = ''
  if (page.value === 'detail' && !current.value.ordinary) go('cards')
}
defineExpose({ back, reset, changeRole, reveal, recordScroll })

function hint(text: string) {
  queue.show(text)
}
function shortcut(title: string) {
  if (title === '许个心愿') panel.value = 'compose'
  else {
    message.value = title + '沿用当前小程序，本稿只演示任务盒。'
    panel.value = 'other'
  }
}
function action(name: string) {
  const w = current.value
  if (name === 'like') {
    w.liked = !w.liked
    w.likes += w.liked ? 1 : -1
    queue.show(w.liked ? '已点赞' : '已取消点赞', 'success')
  } else if (name === 'save') {
    w.saved = !w.saved
    queue.show(w.saved ? '已收藏' : '已取消收藏', 'success')
  } else if (name === 'plaza') browse()
  else if (name === 'cards') go('cards')
  else if (name === 'hang') {
    if (owner.value || opened.value || personal.value.length >= 2) return
    editing.value = undefined
    go('hang')
  } else if (name === 'share' || name === 'rules' || name === 'more' || name === 'mine')
    panel.value = name
}
function send(title: string, card: Card) {
  if (page.value === 'start') {
    draft.value = {
      ...samples(campaign.value)[0],
      title,
      author: card.name,
      text: card.text,
      list: [],
      likes: 0,
      views: 1,
    }
    page.value = 'pending'
    position()
    return
  }
  if (owner.value || opened.value) return
  const change: Card = { ...card, sender: friend.value ? 'friend' : 'self' }
  if (editing.value) {
    Object.assign(editing.value, change)
    reviewing.value = editing.value
  } else {
    if (personal.value.length >= 2) return
    current.value.list.push(change)
    reviewing.value = change
  }
  editing.value = undefined
  back()
  panel.value = 'review'
}
function publish() {
  if (!draft.value) return
  wishes.value[0] = draft.value
  draft.value = undefined
  launched.value = true
  page.value = 'detail'
  index.value = 0
  position()
  queue.show('已发布，邀请朋友来挂第一张卡吧', 'success')
}
function edit(card: Card, withdraw = false) {
  editing.value = card
  if (withdraw) panel.value = 'withdraw'
  else go('hang')
}
function remove(card: Card) {
  current.value.list = current.value.list.filter((c) => c !== card)
  editing.value = undefined
}
function selectReview(card: Card) {
  reviewing.value = card
  panel.value = 'review'
}
function approve(yes: boolean) {
  const pending = reviewing.value
  if (!pending?.pending || !personal.value.includes(pending)) return
  reviewing.value = undefined
  if (yes) pending.pending = false
  else remove(pending)
  panel.value = ''
  queue.show(yes ? '审核通过，卡片已挂上' : '未通过，已退还一个名额', yes ? 'success' : 'warning')
}
function receive() {
  friend.value = true
  panel.value = ''
  page.value = 'detail'
  stack.value = []
  position()
}
function ownBox() {
  friend.value = false
  enter()
}
function withdraw() {
  if (!editing.value) return
  remove(editing.value)
  panel.value = ''
  queue.show('任务卡已撤回', 'success')
}
const headings = {
  share: '分享心愿',
  rules: '活动规则',
  more: '更多操作',
  mine: '我的任务卡',
  withdraw: '撤回这张卡？',
  review: '任务卡已送审',
  compose: '发起心愿',
  other: '其他入口',
}
</script>
<template>
  <view
    class="preview"
    :style="{
      '--status-bar-height': (systemTop || 0) + 'px',
      '--navigation-height': systemTop ? '44px' : '0px',
    }"
    :class="{ space: page === 'plaza' && !twin }"
  >
    <AppNoticeHost :with-app-header="!!systemTop" :items="notices" @dismiss="queue.dismiss" />
    <HomeCover
      v-if="page === 'home'"
      :key="revision"
      :campaign="campaign"
      :pending="!!draft"
      :cards="published(wishes[0])"
      :started="launched"
      :opened="opened"
      :days="Math.ceil(remaining / 86400)"
      :loading="mode === 'loading'"
      :failed="mode === 'failed'"
      @retry="mode = 'normal'"
      @enter="enter"
      @shortcut="shortcut"
      @plaza="browse"
    />
    <view v-if="showPlaza" v-show="page === 'plaza'" :key="revision"
      ><WishPlaza
        :campaign="campaign"
        :wishes="wishes"
        :own="own"
        :opened="opened"
        :pair="twin"
        :mixed="mixed"
        @pick="pick"
        @compose="panel = 'compose'"
        @hint="hint"
        @home="home"
    /></view>
    <template v-if="page === 'detail' || page === 'cards'">
      <PostDetail
        v-if="page === 'detail'"
        :campaign="campaign"
        :wish="current"
        :owner="owner"
        :opened="opened"
        :personal="personal.length"
        @action="action"
      />
      <view v-if="!current.ordinary" :class="{ below: page === 'detail' }">
        <CardList :campaign="campaign" :cards="cards" :remaining="remaining" />
      </view>
    </template>
    <TaskEditor
      v-if="page === 'hang' || page === 'start'"
      :key="revision"
      :campaign="campaign"
      :start="page === 'start'"
      :title="current.title"
      :editing="editing"
      :free="2 - personal.length"
      @back="back"
      @submit="send"
    />
    <view v-if="page === 'pending'" class="pending">
      <view class="label">心愿审核中</view>
      <view class="copy">{{ draft?.title }}</view>
      <button class="primary" @click="publish">模拟审核通过并发布</button>
    </view>
    <AppSheet v-if="panel" :title="headings[panel]" @close="panel = ''">
      <view v-if="panel === 'share'">
        <view class="invite"
          ><view class="label">{{ current.title }}</view>
          <view v-if="!current.ordinary" class="copy">{{
            opened
              ? '任务盒已经开启，一起来看看吧。'
              : '来给我挂一张' + campaign.cardName + '，' + campaign.when + '一起拆开。'
          }}</view>
          <view v-else class="copy">{{ current.text }}</view>
        </view>
        <button class="primary" @click="receive">模拟朋友打开分享</button>
        <view class="footnote">仅在原型内切换视角，不会发送微信消息</view>
      </view>
      <view v-else-if="panel === 'rules'">
        <view class="copy"
          >每人本期可以发起一个任务盒，不能给自己挂卡。每人对同一盒最多投两张，审核中的卡也占名额。</view
        >
        <view class="copy"
          >审核通过后，大家可以看到类别和称呼。{{
            campaign.opens
          }}
          统一开启，之前只有投递者可在本人记录里回看自己的新卡。</view
        >
        <button class="primary" @click="panel = ''">知道了</button>
      </view>
      <view v-else-if="panel === 'more'">
        <button v-if="!current.ordinary" class="link" @click="panel = 'rules'">活动规则</button>
        <button v-if="personal.length" class="link" @click="panel = 'mine'">我的任务卡</button>
        <button class="link" @click="browse">浏览心愿广场</button>
        <button class="link" @click="home">回到我的首页</button>
      </view>
      <view v-else-if="panel === 'review'">
        <view class="copy">审核中仍占用一个名额。通过后，公开列表才会显示这张卡。</view>
        <button class="primary" @click="approve(true)">模拟审核通过</button>
        <button class="link" @click="approve(false)">模拟未通过</button>
        <button class="link" @click="panel = 'mine'">查看我的卡</button>
      </view>
      <view v-else-if="panel === 'mine'">
        <view v-for="(c, i) in personal" :key="i" class="private">
          <view class="label"
            >{{ kinds[c.kind].name }} ·
            {{ c.pending ? '审核中' : opened ? '已开盒' : '已封存' }}</view
          >
          <view class="copy">{{ c.text }}</view>
          <view class="line">
            <button v-if="c.pending" class="link" @click="selectReview(c)">模拟审核</button>
            <button v-if="!opened" class="link" @click="edit(c)">编辑</button>
            <button v-if="!opened" class="link" @click="edit(c, true)">撤回</button>
          </view>
        </view>
      </view>
      <view v-else-if="panel === 'withdraw' && editing">
        <view class="copy">撤回后将释放一个名额，公开列表也会移除这张卡。</view>
        <button class="primary" @click="withdraw">确认撤回</button>
        <button class="link" @click="panel = 'mine'">取消</button>
      </view>
      <view v-else-if="panel === 'compose'">
        <button class="link" @click="shortcut('普通心愿')">普通心愿</button>
        <button v-if="!opened" class="link" @click="ownBox">
          {{ launched ? '查看我的任务盒' : '发起' + campaign.name }}
        </button>
      </view>
      <view v-else class="copy">{{ message }}</view>
    </AppSheet>
  </view>
</template>
<style scoped lang="scss">
@use './paper' as p;
.preview {
  --theme-surface: #fff;
  --theme-line: #eee9e1;
  --theme-muted: #9ca6ae;
  --theme-ink: #222a32;
  --theme-success: #eaf6eb;
  --theme-success-ink: #437b53;
  --theme-warning: #faf1e5;
  --theme-warning-ink: #a35832;
  --theme-teal: #ab4b34;
  --theme-mint: #fbf2ea;
  color: #222a32;
  background: #fefdf9;
  padding: 16rpx 31rpx calc(54rpx + env(safe-area-inset-bottom));
  min-height: calc(100vh - var(--status-bar-height) - var(--navigation-height));
  line-height: 1.5;
  font-size: 26rpx;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.space {
  padding-bottom: calc(190rpx + env(safe-area-inset-bottom));
}
.below {
  margin-top: 42rpx;
}
.pending,
.invite {
  @include p.cream;
  border-radius: 30rpx;
  padding: 32rpx;
  margin: 24rpx 0;
}
.label {
  font-weight: 700;
  font-size: 30rpx;
  overflow-wrap: anywhere;
}
.copy,
.footnote {
  font-size: 26rpx;
  color: #655649;
  margin: 23rpx 0;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.footnote {
  text-align: center;
  font-size: 21rpx;
  color: #a2856c;
}
.primary {
  @include p.main;
}
.link {
  @include p.action;
  color: #b64d36;
  min-height: 86rpx;
  width: 100%;
  font-size: 27rpx;
}
.line {
  display: flex;
}
.private {
  padding: 28rpx 5rpx;
  border-bottom: 2rpx dashed #eedeca;
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import SharedByline from './SharedByline.vue'
import { shareDate } from '@/utils/share-content'
import AppIcon from './AppIcon.vue'
import AppSheet from './AppSheet.vue'
import FavoriteButton from './FavoriteButton.vue'
import WishSupportButton from './WishSupportButton.vue'
import TaskBoxSummary from './TaskBoxSummary.vue'
import ProfileAvatar from './ProfileAvatar.vue'
import WishImages from './WishImages.vue'
import UnverifiedBadge from './UnverifiedBadge.vue'
import IdentityTags from './IdentityTags.vue'
import DetailTopics from './DetailTopics.vue'
import { campuses, type WishPublicContent, type WishSupport } from '@/types/wish'
import { displayTime } from '@/utils/time'
import { boxDate } from '@/utils/box-presentation'
import { boxTag } from '@/utils/wish'
import { articleTopics } from '@/utils/hashtags'
import { openBoxPlaza } from '@/utils/navigation'
import type { BoxEvent, BoxProgress } from '@/types/task-box'
const props = defineProps<{
  post: WishPublicContent
  event?: BoxEvent
  summary?: BoxProgress
  opened: boolean
  landing?: boolean
  owner: boolean
  support?: WishSupport
  favorited?: boolean
  more?: boolean
  browseOnly?: boolean
  busy?: boolean
  unverified?: boolean
  notice?: string
  refreshTarget?: (id: string) => Promise<boolean>
}>()
const emit = defineEmits<{ more: []; share: []; cards: [] }>()
const rules = ref(false)
const author = computed(() => props.post.author)
const article = computed(() =>
  articleTopics(props.post.title || '', props.post.body, props.post.topics),
)
const tag = computed(() => boxTag(props.event?.tag || props.post.task_box_tag))
const extraTags = computed(() => article.value.tags.filter((t) => t.text !== tag.value))
const campus = computed(() => campuses.find((c) => c.value === props.post.campus)?.label)
const opens = computed(() => props.event?.opens_at || props.post.task_box_opens_at)
const published = computed(() => props.post.first_published_at || props.post.published_at)
const progress = computed(() =>
  props.summary?.task_count === undefined ? props.post : props.summary,
)
async function visitPlaza() {
  const id = props.post.task_box_event_id || props.event?.id
  if (!id) return
  try {
    await openBoxPlaza(id)
  } catch {
    uni.$emit('app:notice', { kind: 'error', message: '暂时无法打开心愿广场。' })
  }
}
</script>
<template>
  <view class="post" :class="{ landing }">
    <SharedByline
      v-if="landing"
      label="任务盒"
      :date="published"
      :author="author?.nickname"
      :unverified="unverified"
      :avatar="author?.avatar_url"
    />
    <view v-else class="who">
      <navigator
        v-if="author?.id && author.profile_available !== false"
        class="who person"
        :url="'/pages/public-profile/index?id=' + encodeURIComponent(author.id)"
      >
        <ProfileAvatar :src="author.avatar_url" :size="76" />
        <view class="person"
          ><view class="author">{{ author.nickname || '查看公开主页' }}</view
          ><view v-if="author.display_id" class="id">ID {{ author.display_id }}</view></view
        >
      </navigator>
      <template v-else>
        <ProfileAvatar :src="author?.avatar_url" :size="76" />
        <view class="person"
          ><view class="author">{{
            author?.nickname || author?.display_id || '匿名同学'
          }}</view></view
        >
      </template>
      <UnverifiedBadge v-if="unverified" />
      <button v-if="more" class="more" aria-label="更多" :disabled="busy" @click="emit('more')">
        <view v-for="i in 3" :key="i" class="point" />
      </button>
    </view>
    <IdentityTags
      v-if="author?.identity_tags || author?.grade_label"
      :tags="author.identity_tags"
      :grade-label="author.grade_label"
    />
    <view class="headline">{{ article.title || '未命名心愿' }}</view>
    <view class="body">{{ article.body }}</view>
    <WishImages v-if="post.images?.length" :images="post.images" :wish-id="post.id" />
    <DetailTopics v-if="extraTags.length" :tags="extraTags" active />
    <view class="topic" role="button" @click="visitPlaza">{{ tag }}</view>
    <TaskBoxSummary
      :name="event?.name || post.task_box_event_name"
      :opens-at="opens"
      :data="progress"
      :opened="opened"
      :can-share="owner && !browseOnly && event?.phase === 'collecting'"
      @share="emit('share')"
    />
    <view v-if="landing" class="when"
      >{{ shareDate(opens) }}{{ opened ? ' 已开盒' : ' 开盒'
      }}{{ (event?.phase || post.task_box_phase) === 'paused' ? ' · 已停收' : '' }}</view
    >
    <view v-else class="meta">
      <view
        >{{ (event?.category || post.task_box_category)?.trim() }}&#x3000;{{ campus }}&#x3000;{{
          opened ? '已开盒' : event?.phase === 'paused' ? '已停收' : '截止 ' + boxDate(opens).date
        }}</view
      >
      <view
        ><view v-if="published" class="published">发布 {{ displayTime(published) }}&#x3000;</view
        >开启 {{ displayTime(opens) }}</view
      >
    </view>
    <view v-if="notice" class="ui-copy">{{ notice }}</view>
    <view class="stats">
      <WishSupportButton
        v-if="support"
        task-box
        detail
        :wish-id="post.id"
        :count="support.support_count"
        :supported="support.supported"
        :browse-only="browseOnly"
        :refresh-target="refreshTarget"
      />
      <button class="counter" @click="emit('cards')">
        <view class="doc" />任务卡 {{ progress.task_count ?? '—' }}
      </button>
      <view v-if="post.view_count !== undefined" class="counter"
        ><AppIcon name="eye" :size="24" />浏览 {{ post.view_count }}</view
      >
    </view>
    <view class="buttons">
      <FavoriteButton
        task-box
        kind="wish"
        :target-id="post.id"
        :favorited="favorited"
        :browse-only="browseOnly"
        :refresh-target="refreshTarget"
      />
      <button class="tool share" :disabled="busy" @click="emit('share')">
        <AppIcon v-if="landing" name="send" :size="32" /><view v-else class="symbol"
          ><view class="node" /><view class="node" /><view class="node" /></view
        >分享心愿
      </button>
    </view>
    <view class="links">
      <button v-if="more" class="link" :disabled="busy" @click="emit('more')">更多操作</button>
      <button class="link rules-link" @click="rules = true">活动规则</button>
    </view>
  </view>
  <view v-if="owner && !opened && event?.phase === 'collecting'" class="hint">
    <view class="eye"><AppIcon name="eye" :size="26" /></view>
    <view
      ><view class="strong">这是你自己的任务盒。</view>卡片内容对你也保密，{{ displayTime(opens) }}
      才能拆开。
      <button class="other" @click="visitPlaza">去广场给别人的盒子挂一张 ›</button></view
    >
  </view>
  <button v-if="owner && !opened && event?.phase === 'collecting'" class="main" disabled>
    不能给自己的任务盒挂卡
  </button>
  <AppSheet v-if="rules" title="活动规则" @close="rules = false">
    <view class="ui-section-title">{{ event?.name || post.task_box_event_name || '任务盒' }}</view>
    <view v-if="event?.description" class="body">{{ event.description }}</view>
    <view class="ui-copy"
      >每人本期可以发起一个任务盒，不能给自己挂卡。每人对同一盒最多投两张，审核中的卡也占名额。</view
    >
    <view class="ui-copy"
      >审核通过后，大家可以看到类别和称呼。{{
        displayTime(opens)
      }}
      统一开启，之前只有投递者可在本人记录里回看自己的新卡。</view
    >
    <button class="main" @click="rules = false">知道了</button>
  </AppSheet>
</template>
<style scoped lang="scss">
@use './task-box-paper' as p;
.post {
  @include p.surface;
  padding: 32rpx 32rpx 12rpx;
}
.who,
.stats,
.buttons,
.links,
.hint {
  display: flex;
  align-items: center;
}
.who {
  gap: 18rpx;
}
.person {
  flex: 1;
  overflow-wrap: anywhere;
}
.author {
  font-size: 29rpx;
  font-weight: 750;
  line-height: 39rpx;
}
.id {
  display: block;
  color: #a5afb8;
  font-size: 22rpx;
  line-height: 32rpx;
  margin-top: 7rpx;
}
.more,
.tool,
.link,
.other,
.counter {
  @include p.action;
}
.more {
  width: 60rpx;
  height: 76rpx;
  gap: 6rpx;
}
.point {
  background: #aab2ba;
  height: 8rpx;
  width: 8rpx;
  border-radius: 50%;
}
.headline {
  font-size: 42rpx;
  font-weight: 750;
  line-height: 58rpx;
  margin: 28rpx 0 13rpx;
  overflow-wrap: anywhere;
}
.body {
  color: #535f69;
  line-height: 45rpx;
  font-size: 26rpx;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.who.person {
  margin: 0;
  color: #222a32;
  line-height: 1.5;
  display: flex;
}
.published,
.strong {
  display: inline;
}
.post .topic {
  font-size: 24rpx;
  font-weight: 700;
  margin: 19rpx 0 26rpx;
  color: #b74632;
  line-height: 38rpx;
}
.meta {
  color: #9ba5ad;
  font-size: 23rpx;
  line-height: 40rpx;
  margin: 18rpx 0 20rpx;
}
.stats {
  border-top: 2rpx solid #f2ede7;
  gap: 29rpx;
  color: #909aa3;
  font-size: 23rpx;
  min-height: 84rpx;
  flex-wrap: wrap;
}
.counter {
  gap: 9rpx;
  min-height: 80rpx;
}
.doc {
  width: 19rpx;
  height: 22rpx;
  border: 2rpx solid;
  border-radius: 4rpx;
  position: relative;
}
.doc::before,
.doc::after {
  content: '';
  position: absolute;
  top: 4rpx;
  left: 3rpx;
  width: 9rpx;
  border-top: 2rpx solid;
}
.doc::after {
  top: 9rpx;
  width: 6rpx;
}
.buttons {
  gap: 18rpx;
}
.tool {
  height: 80rpx;
  border: 2rpx solid #ede4da;
  gap: 11rpx;
  border-radius: 22rpx;
  color: #63707a;
  width: 184rpx;
  font-size: 25rpx;
}
.share {
  flex: 1;
}
.symbol {
  position: relative;
  width: 24rpx;
  height: 24rpx;
}
.node {
  position: absolute;
  width: 9rpx;
  height: 9rpx;
  border-radius: 50%;
  border: 2rpx solid;
  left: 0;
  top: 8rpx;
}
.node:nth-child(2),
.node:nth-child(3) {
  left: 14rpx;
  top: 0;
}
.node:nth-child(3) {
  top: 15rpx;
}
.node:nth-child(2)::before,
.node:nth-child(3)::before {
  position: absolute;
  content: '';
  width: 10rpx;
  border-top: 2rpx solid;
  left: -11rpx;
  top: 5rpx;
  transform: rotate(-28deg);
}
.node:nth-child(3)::before {
  top: -1rpx;
  transform: rotate(28deg);
}
.links {
  justify-content: space-between;
  margin-top: 11rpx;
}
.links .rules-link {
  margin-left: auto;
}
.link {
  height: 68rpx;
  color: #c94b31;
  font-size: 23rpx;
  padding: 0 12rpx;
}
.hint {
  gap: 16rpx;
  background: #fdfaf5;
  border: 2rpx dashed #eed7c2;
  border-radius: 22rpx;
  margin-top: 20rpx;
  padding: 20rpx 22rpx 14rpx;
  align-items: flex-start;
  font-size: 22rpx;
  color: #a48467;
  line-height: 36rpx;
}
.eye {
  flex: none;
  line-height: 34rpx;
  filter: sepia(0.8);
}
.strong {
  font-weight: 700;
  color: #9c5433;
}
.other {
  color: #c54b33;
  text-decoration: underline;
  justify-content: flex-start;
  min-height: 50rpx;
  margin-top: 12rpx;
}
.main {
  @include p.main(24rpx);
}
.post {
  color: #222a32;
  overflow-wrap: anywhere;
}
.person {
  min-width: 0;
}
.counter {
  font-size: 23rpx;
  color: #909aa3;
}
.landing.post {
  padding: 30rpx;
  background: var(--theme-surface);
  color: var(--theme-ink);
  border: 1px solid var(--theme-line);
  border-radius: 32rpx;
}
.landing .body {
  color: var(--theme-ink);
  font-size: 28rpx;
  line-height: 1.8;
}
.landing .headline {
  margin: 0 0 18rpx;
  line-height: 1.45;
}
.when {
  margin: 14rpx 0 22rpx;
  font-size: 24rpx;
  color: var(--theme-muted);
}
.landing .stats {
  justify-content: space-between;
  color: var(--theme-muted);
}
.landing .link {
  min-height: 44px;
  color: var(--theme-teal);
  font-size: 26rpx;
  padding: 0;
  font-weight: 600;
}
.landing .buttons {
  --box-favorite-width: 256rpx;
  --box-favorite-height: max(44px, 88rpx);
  gap: 16rpx;
  margin-top: 24rpx;
}
.landing .links {
  margin-top: 13rpx;
}
.landing .share {
  min-height: max(44px, 88rpx);
  font-size: 29rpx;
  border-color: var(--theme-line);
  color: var(--theme-ink);
  font-weight: 600;
}
</style>

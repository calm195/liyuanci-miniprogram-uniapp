<script setup lang="ts">
import HashtagText from '@/components/HashtagText.vue'
import HashtagChips from '@/components/HashtagChips.vue'
import { articleTopics } from '@/utils/hashtags'
import { computed } from 'vue'
import WishSupportButton from '@/components/WishSupportButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import ProfileAvatar from '@/components/ProfileAvatar.vue'
import IdentityTags from '@/components/IdentityTags.vue'
import UnverifiedBadge from '@/components/UnverifiedBadge.vue'
import ContentStats from '@/components/ContentStats.vue'
import ContentToolbar from '@/components/ContentToolbar.vue'
import WishImages from '@/components/WishImages.vue'
import { displayTime } from '@/utils/time'
import { categories, campuses, rewards } from '@/types/wish'
import type { WishResult } from '@/types/wish'
import { publicWishBody, ownWishBody, wishStateLabels, wishContentNotice } from '@/utils/wish'
const props = defineProps<{
  wish: WishResult
  own?: boolean
  compact?: boolean
  readOnly?: boolean
  topicFeed?: boolean
  range?: number
}>()
function openWish() {
  uni.navigateTo({
    url: `/pages/wish-detail/index?id=${encodeURIComponent(props.wish.id)}${props.own ? '&manage=1' : ''}`,
  })
}
const emit = defineEmits<{ supportChange: [] }>()
const body = computed(() => (props.own ? ownWishBody(props.wish) : publicWishBody(props.wish)))
const content = computed(() =>
  body.value ? (props.own ? props.wish.own_content || props.wish.public : props.wish.public) : null,
)
const publicFeed = computed(() => !!props.topicFeed && !props.own && !!content.value)
const article = computed(() =>
  articleTopics(content.value?.title || '', body.value, content.value?.topics),
)
const topics = computed(() => (publicFeed.value ? article.value.tags : []))
const displayedBody = computed(() =>
  publicFeed.value ? article.value.body : body.value || '内容暂不可查看',
)
const contentNotice = computed(() =>
  wishContentNotice(content.value, props.wish.public, props.wish.content_version),
)
const showToolbar = computed(
  () =>
    !props.wish.hidden &&
    ((props.wish.current_state === 'published' && !!content.value) ||
      (props.wish.public?.application_count ?? props.wish.application_count) !== undefined ||
      (props.wish.public?.view_count ?? props.wish.view_count) !== undefined),
)
const author = computed(() =>
  props.own
    ? '我的心愿'
    : body.value
      ? props.wish.public?.author?.nickname || '一位许愿的同学'
      : '',
)
</script>
<template>
  <view class="wish-preview" :class="{ 'own-preview': own }">
    <view role="link" class="wish-preview-link" hover-class="tap-feedback" @click="openWish">
      <view class="card-author">
        <ProfileAvatar
          :src="wish.public?.author?.avatar_url"
          :size="68"
          class="avatar-placeholder"
        />
        <view class="author-copy">
          <text class="author-name">{{ author || '心愿暂不可查看' }}</text>
          <UnverifiedBadge
            v-if="content && (wish.author_unverified || wish.public?.author_unverified)"
          />
          <text v-if="own && !compact" class="author-hint">{{
            wish.hidden
              ? '运营已隐藏'
              : wish.current_state === 'published' && wish.public_visible !== true
                ? wish.public_visible === false
                  ? '暂不可见'
                  : '状态待确认'
                : wishStateLabels[wish.current_state]
          }}</text>
        </view>
        <text
          v-if="content?.category"
          class="category-pill"
          :class="{ mint: content.category === 'help' }"
        >
          {{ categories.find((item) => item.value === content?.category)?.label }}
        </text>
      </view>
      <view v-if="content" class="preview-title"
        ><HashtagText
          :value="(publicFeed ? article.title : content.title) || '未命名心愿'"
          :active="!own && !topicFeed"
          origin="wish"
          :content-id="wish.id"
          :range="range"
      /></view>
      <IdentityTags
        :tags="wish.public?.author?.identity_tags"
        :grade-label="wish.public?.author?.grade_label"
      />
      <view v-if="displayedBody" class="wish-body"
        ><HashtagText
          :value="displayedBody"
          :active="!own && !topicFeed"
          origin="wish"
          :content-id="wish.id"
          :range="range"
      /></view>
    </view>
    <HashtagChips
      v-if="topics.length"
      :tags="topics"
      origin="wish"
      :content-id="wish.id"
      :range="range"
    />
    <view class="wish-preview-link" hover-class="tap-feedback" @click="openWish">
      <WishImages
        v-if="wish.public?.images?.length"
        :images="wish.public.images"
        :wish-id="wish.id"
        compact
      />
      <text v-if="wish.expires_at || wish.public?.expires_at" class="expiry-date"
        >到期 {{ displayTime(wish.expires_at || wish.public?.expires_at || '') }}</text
      >
      <text v-if="contentNotice" class="notice">{{ contentNotice }}</text>
      <view v-if="content || !compact" class="card-meta">
        <view v-if="content?.campus" class="meta-item">
          <AppIcon name="pin" :size="28" />
          <text class="ui-text">{{
            campuses.find((item) => item.value === content?.campus)?.label
          }}</text>
        </view>
        <view v-if="content?.reward_method" class="meta-item">
          <AppIcon name="gift" :size="28" />
          <text class="ui-text">{{
            content.reward_text ||
            rewards.find((item) => item.value === content?.reward_method)?.label
          }}</text>
        </view>
        <text v-if="!compact" class="wish-link">查看心愿 ›</text>
      </view>
    </view>
    <ContentToolbar v-if="showToolbar">
      <WishSupportButton
        v-if="
          !readOnly &&
          wish.current_state === 'published' &&
          wish.public?.support_count !== undefined
        "
        :wish-id="wish.id"
        :count="wish.public.support_count"
        :supported="wish.public.supported === true"
        @change="emit('supportChange')"
      />
      <view v-else-if="readOnly && wish.public?.support_count !== undefined" class="content-action">
        <AppIcon name="thumb-up" :size="30" />
        <text class="preview-action-text">赞 {{ wish.public.support_count }}</text>
      </view>
      <navigator
        v-if="wish.current_state === 'published' && content"
        class="content-action"
        :url="`/pages/wish-detail/index?id=${encodeURIComponent(wish.id)}&section=comments`"
        ><AppIcon name="chat" :size="28" /><text class="preview-action-text"
          >评论 {{ wish.public?.comment_count ?? wish.comment_count ?? 0 }}</text
        ></navigator
      >
      <ContentStats
        :applications="wish.public?.application_count ?? wish.application_count"
        :views="wish.public?.view_count ?? wish.view_count"
      />
    </ContentToolbar>
  </view>
</template>

<style scoped>
.wish-preview {
  display: block;
  margin: 0 0 24rpx;
  padding: 32rpx;
  border: 0;
  border-radius: 32rpx;
  background: var(--theme-surface);
}
.wish-preview.own-preview {
  margin: 0;
  padding: 0;
}
.wish-preview .card-author {
  margin: 0 0 24rpx;
}
.wish-preview .author-name {
  margin: 0;
  font-size: 28rpx;
  line-height: 1.6;
}
.wish-preview .author-hint {
  margin: 4rpx 0 0;
  font-size: 24rpx;
  line-height: 1.6;
}
.wish-preview .preview-title {
  display: block;
  margin: 0 0 12rpx;
  font-size: 32rpx;
  line-height: 1.5;
  font-weight: 700;
}
.wish-preview .wish-body {
  margin: 16rpx 0;
  font-size: 28rpx;
  line-height: 1.6;
}
.wish-preview .category-pill,
.wish-preview .preview-action-text {
  margin: 0;
}
.wish-preview .card-meta {
  margin: 24rpx 0 0;
  font-size: 24rpx;
  line-height: 1.6;
}
.wish-preview-link {
  margin: 0;
  color: var(--theme-ink);
}

.expiry-date {
  display: block;
  color: var(--theme-muted);
  font-size: 24rpx;
  margin-top: 16rpx;
}
.wish-link {
  margin-left: auto;
  color: var(--theme-teal);
  font-size: 26rpx;
  font-weight: 600;
  white-space: nowrap;
}
</style>

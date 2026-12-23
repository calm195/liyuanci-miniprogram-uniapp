<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppNotice from '@/components/AppNotice.vue'
import { computed } from 'vue'
import AppPage from '@/components/AppPage.vue'
import GuideAuthorStatus from '@/components/GuideAuthorStatus.vue'
import LoginLink from '@/components/LoginLink.vue'
import { useGuideList } from '@/composables/use-guide-list'
import { guideCategoryLabel, listMyGuides } from '@/api/guides'
import { session } from '@/utils/session'

const signedIn = computed(() => {
  session.getEpoch()
  return !!session.getToken()
})
const { items, error, busy, cursor, load } = useGuideList(listMyGuides, () => signedIn.value)
</script>
<template>
  <AppPage responsive-padding>
    <view class="guide-mine-intro">
      <view class="guide-mine-intro-copy">
        <text class="guide-workspace-title">我的攻略</text>
        <text class="ui-meta">继续编辑攻略，查看审核结果</text>
      </view>
      <view class="guide-workspace-icon" aria-hidden="true"
        ><AppIcon name="book" :size="52"
      /></view>
      <navigator
        v-if="signedIn"
        url="/pages/guides/editor"
        class="ui-button ui-button-primary guide-create"
        >写攻略</navigator
      >
      <LoginLink v-else primary class="guide-create">登录后管理我的攻略</LoginLink>
    </view>
    <view v-if="signedIn" class="guide-mine-list">
      <navigator
        v-for="item in items"
        :key="item.id"
        class="ui-section guide-mine-item"
        :url="'/pages/guides/editor?id=' + encodeURIComponent(item.id)"
      >
        <view class="guide-card-meta">
          <text class="guide-card-category">{{ guideCategoryLabel(item.category) }}</text>
          <GuideAuthorStatus :visible="item.public_visible" :status="item.status" />
        </view>
        <text class="ui-section-title guide-mine-title">{{ item.title || '未命名攻略' }}</text>
        <text v-if="item.excerpt" class="guide-mine-excerpt">{{ item.excerpt }}</text>
        <view v-if="item.rejection_reason" class="guide-mine-rejection">
          <text class="guide-rejection-label">驳回原因</text>
          <text class="guide-rejection-copy">{{ item.rejection_reason }}</text>
        </view>
        <view class="guide-card-footer">
          <text v-if="item.status !== 'published'" class="ui-meta">{{
            item.public_revision
              ? item.public_visible === true
                ? '原版本仍可阅读'
                : item.public_visible === false
                  ? '原版本暂不可见'
                  : '原版本状态待确认'
              : '首稿'
          }}</text>
          <view class="guide-card-action">
            <text>{{
              item.status === 'pending' || item.can_edit === false ? '查看' : '编辑'
            }}</text>
            <text aria-hidden="true">›</text>
          </view>
        </view>
      </navigator>
      <view v-if="!items.length && (busy || !error)" class="ui-section guide-mine-empty">
        <text class="ui-meta">{{ busy ? '正在读取我的攻略…' : '还没有攻略' }}</text>
      </view>
      <AppNotice :message="error" kind="error" />
      <AutomaticRead
        scope="guides/mine"
        :enabled="!!(error && !cursor)"
        :busy="!!busy"
        @read="load(false)"
      /><button
        v-if="cursor"
        class="ui-button guide-mine-more"
        :disabled="busy"
        :loading="isPageActionPending('guide-mine-page')"
        @click="runPageAction(() => load(!!cursor), 'guide-mine-page')"
      >
        加载下一页
      </button>
    </view>
  </AppPage>
</template>
<style scoped>
.guide-mine-intro {
  display: grid;
  column-gap: 24rpx;
  row-gap: 24rpx;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  margin-bottom: 26rpx;
  padding: 28rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 28rpx;
  background: var(--theme-mint);
}
.guide-mine-intro-copy,
.guide-mine-list,
.page .guide-mine-item {
  display: grid;
  min-width: 0;
}
.guide-mine-intro-copy {
  gap: 6rpx;
}
.guide-workspace-title {
  color: var(--theme-ink);
  font-size: 40rpx;
  font-weight: 700;
  line-height: 1.3;
}
.guide-workspace-icon {
  display: grid;
  width: 86rpx;
  height: 86rpx;
  place-items: center;
  border: 1rpx solid var(--theme-line);
  border-radius: 24rpx;
  background: var(--theme-surface);
}
.page .guide-create {
  grid-column: 1 / -1;
  justify-self: start;
  width: auto;
  min-height: 44px;
  margin: 0;
  padding: 12rpx 36rpx;
}
.guide-mine-list {
  gap: 18rpx;
}
.page .guide-mine-item {
  gap: 12rpx;
  margin: 0;
  padding: 24rpx;
  border: 1rpx solid var(--theme-line);
  border-radius: 24rpx;
}
.guide-card-meta,
.guide-card-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  align-items: center;
  justify-content: space-between;
}
.guide-card-category {
  color: var(--theme-teal);
  font-size: 24rpx;
  font-weight: 600;
}
.guide-mine-title,
.guide-mine-excerpt,
.guide-rejection-copy {
  overflow-wrap: anywhere;
  word-break: break-word;
}
.guide-mine-title {
  margin: 0;
}
.guide-mine-excerpt {
  display: -webkit-box;
  overflow: hidden;
  color: var(--theme-muted);
  font-size: 26rpx;
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.guide-mine-rejection {
  display: grid;
  gap: 4rpx;
  padding: 14rpx 18rpx;
  border-radius: 16rpx;
  color: var(--theme-danger);
  background: var(--theme-peach);
  font-size: 24rpx;
  line-height: 1.5;
}
.guide-rejection-label {
  font-weight: 600;
}
.guide-card-footer {
  min-height: 42rpx;
  padding-top: 12rpx;
  border-top: 1rpx solid var(--theme-line);
}
.guide-card-action {
  display: flex;
  align-items: center;
  gap: 6rpx;
  color: var(--theme-teal);
  font-size: 24rpx;
  font-weight: 600;
}
.page .guide-mine-empty,
.page .guide-mine-more {
  margin: 0;
}
.page .guide-mine-empty {
  text-align: center;
}
</style>

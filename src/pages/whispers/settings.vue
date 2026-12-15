<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import AppPage from '@/components/AppPage.vue'

import CommentIdentity from '@/components/CommentIdentity.vue'
import CommentTime from '@/components/CommentTime.vue'
import { useCommentIdentity } from '@/stores/comment-identity'
import { useOwnCommentRefresh } from '@/composables/use-comment-location'
const identities = useCommentIdentity()

import { ref, computed, watch } from 'vue'
import { onShow, onLoad } from '@dcloudio/uni-app'
import { callWhisper } from '@/api/whispers'
import { session } from '@/utils/session'
import { useUserStore } from '@/stores/user'
import { useWhispersStore } from '@/stores/whispers'
import { useWhisperPage } from '@/composables/use-whisper-page'
import { canWhisperAction, whisperKey } from '@/utils/whispers'
import { whisperText, mergeWhisperPage } from '@/utils/whisper-content'
import type { NicknameState, OwnerComment } from '@/types/whispers'
const module = useWhispersStore()
const rename = ref(false)

const user = useUserStore()
const tab = ref<'nickname' | 'comments'>('nickname')
onLoad((query) => {
  rename.value = query?.rename === '1'
  if (query?.tab === 'comments') tab.value = 'comments'
})
const state = ref<NicknameState | null>(null)
const label = ref('')
const nickCount = computed(() => Array.from(label.value).length)
const nickValid = computed(
  () =>
    nickCount.value <= 20 &&
    Array.from(label.value.trim()).length >= 2 &&
    label.value.trim() !== state.value?.active?.label,
)
const comments = ref<OwnerComment[]>([])
const cursor = ref<string | null>(null)
const ready = ref(false)
const seen = new Set<string>()
const page = useWhisperPage(() => {
  state.value = null
  label.value = ''
  comments.value = []
  cursor.value = null
  ready.value = false
  seen.clear()
})
const { busy, writing, error, notice, retryReady } = page
const locked = computed(() => busy.value || writing.value || retryReady.value)
const canSave = computed(
  () =>
    !!module.config?.enabled &&
    canWhisperAction('NicknameState', state.value, 'whisperNicknameSet'),
)
const candidateLabels = {
  scanning: '安全检查中',
  review_pending: '等待审核',
  approved: '已通过',
  rejected: '未通过',
  restricted: '已限制',
  isolated: '安全处理中',
}
async function load(more = false) {
  if (more && !cursor.value) return
  const previous = more ? cursor.value! : undefined
  const selected = tab.value
  await page.read(async (active) => {
    if (!session.getToken()) return
    if (!more) await Promise.all([module.refresh(), identities.refresh()])
    if (!active()) return
    if (!module.config?.enabled) throw new Error('悄悄话尚未开放或当前不可用。')
    if (selected === 'nickname') {
      const result = await callWhisper('whisperNicknameGet', {})
      if (active()) {
        state.value = result
      }
    } else {
      const result = await callWhisper('whisperOwnCommentsList', {
        query: { limit: 20, ...(previous ? { cursor: previous } : {}) },
      })
      if (!active()) return
      if (!more) seen.clear()
      const merged = mergeWhisperPage(more ? comments.value : [], result, previous, seen)
      comments.value = merged.items
      cursor.value = merged.cursor
    }
    ready.value = true
  }, more)
}
async function switchTab(value: 'nickname' | 'comments') {
  if (locked.value || tab.value === value) return
  tab.value = value
  comments.value = []
  cursor.value = null
  ready.value = false
  await load()
}
async function save() {
  if (!canSave.value || !state.value || locked.value) return
  try {
    await page.write(
      'whisperNicknameSet',
      {
        data: { label: whisperText(label.value, 2, 20), expected_version: state.value.version },
        key: whisperKey(),
      },
      (result) => {
        state.value = result
        label.value = ''
        rename.value = false
        void identities.refresh()
        notice.value = '昵称已提交审核，通过后可以使用。'
      },
      () => load(),
    )
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '请核对昵称。'
  }
}
async function openComment(comment: OwnerComment) {
  if (locked.value || !comments.value.includes(comment)) return
  if (!comment.post_id) {
    notice.value = '原帖已关闭或当前不可查看。'
    return
  }
  await page.read(async (active) => {
    try {
      const post = await callWhisper('whisperPostGet', { path: { post_id: comment.post_id! } })
      if (!active()) return
      if (post.id !== comment.post_id) throw new Error('原帖已关闭或当前不可查看。')
      if (!post.comments_open) {
        notice.value = '原帖评论已关闭，当前仅供阅读。'
      }
      uni.navigateTo({ url: `/pages/whispers/detail?id=${encodeURIComponent(post.id)}` })
    } catch {
      if (active()) notice.value = '原帖已关闭、违规或当前不可查看。'
    }
  }, true)
}
async function withdraw(comment: OwnerComment) {
  if (
    !comments.value.includes(comment) ||
    !canWhisperAction('OwnerComment', comment, 'whisperCommentWithdraw')
  )
    return
  const decision = await uni.showModal({
    title: '撤回这条暖评？',
    content:
      '记录 ' +
      comment.id.slice(-6) +
      (comment.reply_to_label
        ? ' · 回复 ' +
          (Array.from(comment.reply_to_label).length > 10
            ? Array.from(comment.reply_to_label).slice(0, 10).join('') + '…'
            : comment.reply_to_label)
        : '') +
      '\n' +
      (comment.body || ''),
    confirmText: '撤回',
  })
  if (!decision.confirm || !comments.value.includes(comment)) return
  await page.write(
    'whisperCommentWithdraw',
    {
      path: { comment_id: comment.id },
      data: { expected_version: comment.version },
      key: whisperKey(),
    },
    (result) => {
      if (result.id !== comment.id) throw new Error('返回的评论目标不匹配，请下拉重试。')
      comments.value = comments.value.map((item) => (item.id === result.id ? result : item))
      notice.value = '评论已撤回。'
    },
    () => load(),
  )
}
const ownRefresh = useOwnCommentRefresh<OwnerComment>(
  () => (tab.value === 'comments' && !locked.value ? comments.value : []),
  (id) => callWhisper('whisperOwnCommentGet', { path: { comment_id: id } }),
  (row, fresh) => {
    comments.value = comments.value.flatMap((i) => (i.id === row.id ? (fresh ? [fresh] : []) : [i]))
  },
)
watch([tab, locked, () => comments.value.map((i) => i.id).join(',')], ownRefresh.start)
page.onRefresh(() => load())
onShow(() => {
  void load()
})
useLoginRefresh(() => load())
</script>
<template>
  <AppPage responsive-padding>
    <LoginLink v-if="!user.isLoggedIn" class="ui-link">登录后设置评论身份</LoginLink>
    <view v-else class="settings-tabs">
      <button
        class="ui-button"
        :class="{ selected: tab === 'nickname' }"
        :disabled="locked"
        :loading="isPageActionPending('whisper-settings-tab-nickname')"
        @click="runPageAction(() => switchTab('nickname'), 'whisper-settings-tab-nickname')"
      >
        身份与昵称
      </button>
      <button
        class="ui-button"
        :class="{ selected: tab === 'comments' }"
        :disabled="locked"
        :loading="isPageActionPending('whisper-settings-tab-comments')"
        @click="runPageAction(() => switchTab('comments'), 'whisper-settings-tab-comments')"
      >
        我的评论
      </button>
    </view>
    <view v-if="tab === 'nickname' && state" class="identity-settings">
      <view class="identity-banner">
        <image class="pond" src="/static/illustrations/pond.jpg" mode="aspectFill" />
        <text class="identity-settings-title" role="heading">评论身份</text>
        <text class="identity-settings-caption">心愿与悄悄话共用</text>
      </view>
      <view class="identity-card">
        <CommentIdentity
          settings
          caption="评论身份"
          :identity="identities.preference"
          :invalid="identities.warning"
          :disabled="locked || !user.validated"
          @configure="rename = true"
      /></view>
    </view>
    <view v-if="tab === 'nickname' && state" class="identity-card nickname-card">
      <view class="nick-head"
        ><text class="ui-copy field-label">悄悄话昵称</text
        ><button v-if="canSave" class="nick-edit" @click="rename = !rename">
          {{ rename ? '收起' : state.active ? '修改' : '设置' }}
        </button></view
      >
      <text class="ui-copy current-nickname truncate-name">{{
        state.active?.label ? '当前昵称 ' + state.active.label : '暂无生效昵称'
      }}</text>
      <view v-if="state.candidate" class="notice"
        ><text class="ui-copy truncate-name">{{ state.candidate.label }}</text
        ><text class="ui-copy">{{ candidateLabels[state.candidate.status] }}</text
        ><text v-if="state.candidate.review_result?.decision === 'rejected'" class="ui-copy"
          >你发布的内容含有违规信息</text
        ></view
      >
      <input
        v-if="canSave && rename"
        v-model="label"
        class="ui-input"
        :maxlength="-1"
        :disabled="locked"
        placeholder="输入新昵称，2至20个字"
        placeholder-class="field-placeholder"
      />
      <view v-if="canSave && rename" class="nick-footer"
        ><text>{{ nickCount }} / 20</text
        ><button
          class="ui-button ui-button-primary"
          :disabled="locked || !nickValid"
          :loading="isPageActionPending('whisper-settings-nickname')"
          @click="runPageAction(save, 'whisper-settings-nickname')"
        >
          提交审核
        </button></view
      >
    </view>
    <view v-if="tab === 'comments'">
      <view
        v-for="comment in comments"
        :key="comment.id"
        :data-comment-id="comment.id"
        class="ce-record"
      >
        <view class="ce-record-heading">
          <text class="ce-clip">{{ comment.root_comment_id ? '我的回复' : '我的暖评' }}</text>
          <text class="ce-record-state">{{
            comment.status === 'withdrawn'
              ? '已撤回'
              : comment.status === 'rejected'
                ? '未通过'
                : comment.public_visible === true
                  ? '已公开'
                  : comment.public_visible === false
                    ? '未公开'
                    : '状态待确认'
          }}</text>
        </view>
        <view class="ce-record-context">
          <text class="ce-record-reference">记录 {{ comment.id.slice(-6) }}</text>
          <text v-if="comment.reply_to_label" class="ce-clip ce-record-target"
            >回复 {{ comment.reply_to_label }}</text
          >
        </view>
        <text
          v-if="comment.body"
          class="ce-record-copy"
          @click="runPageAction(() => openComment(comment), 'whisper-settings-open:' + comment.id)"
          >{{ comment.body }}</text
        >
        <view class="ce-record-meta">
          <CommentTime
            v-if="comment.public_visible && comment.published_at"
            :time="comment.published_at"
          />
        </view>
        <text v-if="comment.review_result?.decision === 'rejected'" class="ce-record-note"
          >你发布的内容含有违规信息</text
        >
        <text v-if="!comment.post_id" class="ce-record-note">原帖已关闭或当前不可查看。</text>
        <view class="ce-record-actions">
          <button
            v-if="comment.post_id"
            class="ce-link ce-source"
            :disabled="locked"
            :loading="isPageActionPending('whisper-settings-open:' + comment.id)"
            @click="
              runPageAction(() => openComment(comment), 'whisper-settings-open:' + comment.id)
            "
          >
            查看原帖
          </button>
          <navigator
            v-if="
              comment.post_id && canWhisperAction('OwnerComment', comment, 'whisperCommentUpdate')
            "
            :url="`/pages/whispers/detail?id=${encodeURIComponent(comment.post_id)}&compose=1&commentId=${encodeURIComponent(comment.id)}`"
            class="ce-link"
            >修改</navigator
          >

          <button
            v-if="canWhisperAction('OwnerComment', comment, 'whisperCommentWithdraw')"
            class="ce-link"
            :disabled="locked"
            :loading="isPageActionPending('whisper-settings-withdraw:' + comment.id)"
            @click="
              runPageAction(() => withdraw(comment), 'whisper-settings-withdraw:' + comment.id)
            "
          >
            撤回
          </button>
        </view>
      </view>
      <text v-if="ready && !comments.length && !busy && !error" class="ui-copy"
        >还没有评论记录。</text
      >
      <button
        v-if="cursor"
        class="ui-button"
        :disabled="locked"
        :loading="isPageActionPending('whisper-settings-more')"
        @click="runPageAction(() => load(true), 'whisper-settings-more')"
      >
        加载下一页
      </button>
    </view>
    <button
      v-if="retryReady"
      class="ui-button ui-button-primary"
      :disabled="writing"
      :loading="isPageActionPending('whisper-settings-retry')"
      @click="runPageAction(page.retry, 'whisper-settings-retry')"
    >
      核实本次设置
    </button>
    <AppNotice :message="notice" :kind="notice === '评论已撤回。' ? 'success' : 'info'" /><AppNotice
      :message="error"
      kind="error"
    />
  </AppPage>
</template>
<style scoped lang="scss">
@use '@/styles/comment-link.scss';
@use '@/styles/comment-record.scss';
.nick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
button.nick-edit {
  color: var(--theme-teal);
  font-size: 26rpx;
  border: 0;
  background: transparent;
  width: auto;
  margin: 0;
}
.truncate-name {
  display: block;
  max-width: 12em;
  min-width: 0;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.identity-settings {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin: 28rpx 0;
}
.identity-settings-title,
.identity-settings-caption {
  margin: 0;
}
.identity-settings-title {
  color: var(--theme-ink);
  font-size: 36rpx;
  font-weight: 680;
}
.identity-settings-caption {
  color: var(--theme-muted);
  font-size: 25rpx;
}
.ui-section.ce-group {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  min-width: 0;
}

.settings-tabs {
  display: flex;
  gap: 20rpx;
}
.settings-tabs button {
  flex: 1;
}
.selected {
  color: var(--theme-teal);
  font-weight: 600;
}
.field-label,
.current-nickname {
  display: block;
  margin-bottom: 20rpx;
}
.current-nickname {
  font-size: 36rpx;
  font-weight: 600;
}
.settings-tabs {
  justify-content: center;
  gap: 52rpx;
  margin: 0 -24rpx;
  background: var(--theme-surface);
  border-bottom: 2rpx solid var(--theme-line);
}
.settings-tabs button.ui-button {
  margin: 0;
  padding: 0;
  position: relative;
  flex: none;
  min-height: 102rpx;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--theme-muted);
  font-size: 28rpx;
  font-weight: 580;
}
.settings-tabs button.ui-button.selected {
  color: var(--theme-ink);
  font-weight: 700;
}
.settings-tabs button::after,
button.nick-edit::after {
  border: 0;
}
.settings-tabs button.selected::before {
  content: '';
  position: absolute;
  bottom: 2rpx;
  left: 50%;
  margin-left: -24rpx;
  height: 6rpx;
  width: 48rpx;
  border-radius: 12rpx;
  background: var(--theme-brand);
}
.identity-settings {
  gap: 24rpx;
  margin: 32rpx 0 24rpx;
}
.identity-banner {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 36rpx;
  height: 228rpx;
  gap: 12rpx;
  background: #ffeace;
  border-radius: 38rpx;
}
.pond {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.identity-settings-title {
  position: relative;
  color: #183451;
  font-size: 42rpx;
  letter-spacing: 0.02em;
}
.identity-settings-caption {
  position: relative;
  color: #68594a;
  font-size: 24rpx;
}
.identity-card {
  background: var(--theme-surface);
  padding: 32rpx;
  border: 2rpx solid var(--theme-line);
  border-radius: 36rpx;
}
.nickname-card {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}
.nickname-card .field-label {
  font-size: 32rpx;
  font-weight: 650;
  margin: 0;
}
.nickname-card .current-nickname {
  font-size: 26rpx;
  font-weight: 400;
  color: var(--theme-muted);
  max-width: 100%;
  margin: 0;
}
.nickname-card .nick-edit {
  font-weight: 620;
  padding: 0;
  line-height: 64rpx;
}
.nickname-card .ui-input {
  background: var(--theme-comment-soft, #f4f6f8);
  border: 2rpx solid var(--theme-line);
  border-radius: 26rpx;
  font-size: 30rpx;
  padding: 18rpx 22rpx;
}
.nick-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--theme-muted);
  font-size: 26rpx;
}
.nick-footer button.ui-button {
  margin: 0;
  width: auto;
  min-width: 168rpx;
  padding: 14rpx 38rpx;
  border-radius: 60rpx;
  min-height: 84rpx;
}
.identity-card text,
.identity-banner text,
.nick-footer text {
  margin: 0;
}
.identity-card .truncate-name {
  white-space: nowrap;
}
.identity-banner .identity-settings-title {
  line-height: 1.35;
}
</style>

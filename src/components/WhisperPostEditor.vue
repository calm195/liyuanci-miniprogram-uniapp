<script setup lang="ts">
import { computed, ref } from 'vue'
import EditorHashtagPreview from '@/components/EditorHashtagPreview.vue'
import WhisperIdentity from '@/components/WhisperIdentity.vue'
import WishImageEditor from '@/components/WishImageEditor.vue'
import { useUserStore } from '@/stores/user'
import { whisperStates } from '@/utils/whisper-content'
import type { useWhisperPostEditor } from '@/composables/use-whisper-post-editor'
const user = useUserStore()
const props = defineProps<{
  editor: ReturnType<typeof useWhisperPostEditor>
  openVerification: () => void
}>()
const {
  module,
  record,
  id,
  title,
  body,
  topics,
  titleTopics,
  imageIds,
  imagesBusy,
  imagesPicking,
  mode,
  tags,
  nickname,
  identityNotice,
  identityNeedsConfirmation,
  confirmIdentity,
  page,
  busy,
  writing,
  error,
  notice,
  retryReady,
  locked,
  canSave,
  needsVerification,
  changed,
  allowed,
  save,
  submitDraft,
  draftMessage,
  withdraw,
  commentsSetting,
} = props.editor
const topicEditor = ref<{ finish: () => boolean } | null>(null)
const editingTopic = ref(false)
const choosing = ref(false)
const imageScanStates = computed(() =>
  Object.fromEntries(record.value?.images?.map(({ id, scan_state }) => [id, scan_state]) ?? []),
)
async function saveDraft(submit = false) {
  if (choosing.value) return
  if (topicEditor.value?.finish() === false) return
  if (locked.value || imagesBusy.value || (!submit && !changed.value)) return
  if (changed.value && record.value?.status === 'published' && !identityNeedsConfirmation.value) {
    const confirmed = await new Promise<boolean>((resolve) =>
      uni.showModal({
        title: submit ? '提交修改？' : '保存为草稿？',
        content: '保存后，这条悄悄话和原评论将暂时撤下。重新提交并通过审核后，悄悄话会再次公开。',
        confirmText: submit ? '确认提交' : '保存草稿',
        cancelText: '继续编辑',
        success: (result) => resolve(result.confirm),
        fail: () => resolve(false),
      }),
    )
    if (!confirmed) return
  }
  if (submit) await submitDraft()
  else await save()
}
</script>
<template>
  <view class="post-editor">
    <text v-if="record" class="editor-status">当前状态 · {{ whisperStates[record.status] }}</text>
    <text v-if="record?.review_result?.decision === 'rejected'" class="ui-copy"
      >你发布的内容含有违规信息</text
    >

    <LoginLink v-if="!user.isLoggedIn" class="ui-link"
      >登录后{{ id ? '编辑悄悄话' : '写悄悄话' }}</LoginLink
    >
    <button v-else-if="needsVerification" class="ui-button" @click="openVerification">
      完成学生认证后可提交悄悄话
    </button>
    <text v-else-if="module.workspace?.write_restricted && !canSave" class="ui-copy"
      >当前账号无法发布悄悄话。</text
    >
    <view v-if="canSave" class="editor-fields">
      <EditorHashtagPreview
        ref="topicEditor"
        v-model:title="title"
        v-model:body="body"
        v-model:topics="topics"
        v-model:title-topics="titleTopics"
        id-prefix="whisper"
        title-placeholder="给悄悄话起个名字"
        body-placeholder="写下想说的话"
        :body-limit="500"
        :disabled="locked"
        @editing-change="editingTopic = $event"
      />
    </view>
    <text v-else-if="record?.body" class="ui-copy whitespace-pre-wrap">{{ record.body }}</text>
    <WishImageEditor
      v-if="canSave && module.config?.media_enabled"
      v-model="imageIds"
      whisper
      :scan-states="imageScanStates"
      :disabled="locked"
      @busy="imagesBusy = $event"
      @picking="imagesPicking = $event"
    />
    <WhisperIdentity
      v-if="canSave"
      v-model:mode="mode"
      v-model:tags="tags"
      v-model:nickname="nickname"
      :config="module.config"
      :disabled="locked"
      :original-nickname-unavailable="identityNeedsConfirmation && mode === 'named'"
      profile-defaults
      @choosing="choosing = $event"
    />
    <text v-if="identityNotice" class="editor-status">{{ identityNotice }}</text>
    <view v-if="canSave && identityNeedsConfirmation" class="editor-fields">
      <text class="editor-status"
        >原身份资料已更新。修改这条悄悄话前，请确认当前选项或重新选择。</text
      >
      <button class="ui-button" :disabled="locked" @click="confirmIdentity">
        {{
          mode === 'named' && nickname?.active ? `采用「${nickname.active.label}」` : '确认当前身份'
        }}
      </button>
    </view>
    <text v-if="draftMessage" class="editor-status">{{ draftMessage }}</text>
    <button
      v-if="canSave || allowed('whisperPostSubmit')"
      class="ui-button ui-button-primary"
      :disabled="choosing || locked || imagesBusy || identityNeedsConfirmation"
      :loading="isPageActionPending('pages-whispers-editor-button-3')"
      @click="runPageAction(() => saveDraft(true), 'pages-whispers-editor-button-3')"
    >
      提交审核
    </button>
    <button
      v-if="canSave"
      class="ui-button"
      :disabled="
        choosing || locked || imagesBusy || (!changed && !editingTopic) || identityNeedsConfirmation
      "
      :loading="isPageActionPending('whisper-save-draft')"
      @click="runPageAction(() => saveDraft(), 'whisper-save-draft')"
    >
      存入草稿箱
    </button>
    <button
      v-if="allowed('whisperPostWithdraw')"
      class="ui-button"
      :disabled="locked"
      :loading="isPageActionPending('pages-whispers-editor-button-4')"
      @click="runPageAction(withdraw, 'pages-whispers-editor-button-4')"
    >
      撤回帖子
    </button>
    <button
      v-if="allowed('whisperCommentsSetting')"
      class="ui-button"
      :disabled="locked"
      :loading="isPageActionPending('pages-whispers-editor-button-5')"
      @click="runPageAction(commentsSetting, 'pages-whispers-editor-button-5')"
    >
      {{ record?.comments_open ? '关闭评论' : '恢复评论' }}
    </button>
    <text v-if="allowed('whisperCommentsSetting')" class="editor-status">
      关闭评论后，已公开的暖评仍可阅读。
    </text>
    <button
      v-if="retryReady"
      class="ui-button ui-button-primary"
      :disabled="writing"
      :loading="isPageActionPending('pages-whispers-editor-button-6')"
      @click="runPageAction(page.retry, 'pages-whispers-editor-button-6')"
    >
      核实本次悄悄话
    </button>
    <text v-if="busy" class="ui-copy">加载中…</text
    ><AppNotice :message="notice" kind="info" /><AppNotice
      :message="error"
      :kind="retryReady ? 'uncertain' : 'error'"
    />
  </view>
</template>
<style scoped>
.post-editor,
.editor-fields {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 18rpx;
}
.editor-fields {
  gap: 12rpx;
  padding: 28rpx;
  border: 1px solid var(--theme-line);
  border-radius: 34rpx;
  background: var(--theme-surface);
}
.editor-status {
  margin: 0;
  color: var(--theme-muted);
  font-size: 25rpx;
  line-height: 1.5;
}
</style>

<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import type { useWhisperCommentEditor } from '@/composables/use-whisper-comment-editor'

import CommentComposer from '@/components/CommentComposer.vue'
import CommentIdentity from '@/components/CommentIdentity.vue'
const props = defineProps<{ editor: ReturnType<typeof useWhisperCommentEditor> }>()
const {
  id,
  rootId,
  record,
  post,
  body,
  identityNotice,
  expanded,
  page,
  writing,
  error,
  notice,
  retryReady,
  locked,
  canSubmit,
  submit,
  identitySnapshot,
  choosing,
  replyLabel,
  identities,
} = props.editor
</script>
<template>
  <view v-show="expanded" class="inline-comment-editor">
    <CommentComposer
      v-model="body"
      :expanded="expanded"
      :title="id ? '编辑我的暖评' : rootId ? '回复 ' + (replyLabel || '这条暖评') : '写一条暖评'"
      :editable="canSubmit"
      :disabled="locked"
      :submit-disabled="locked || choosing"
      :loading="isPageActionPending('pages-whispers-comment-editor-button-2')"
      :submit-label="id ? '保存修改' : rootId ? '发送回复' : '发送暖评'"
      :maxlength="-1"
      :focus="expanded && canSubmit"
      :can-cancel="!!(body || id || rootId) && !retryReady"
      @cancel="editor.cancel"
      @close="editor.close"
      @submit="runPageAction(submit, 'pages-whispers-comment-editor-button-2')"
    >
      <template #identity>
        <text v-if="identities.upgrade('whisper')" class="ui-copy">请更新小程序后再发言</text>
        <CommentIdentity
          v-else-if="identitySnapshot && canSubmit"
          :identity="identitySnapshot"
          :reopen="editor.returningNickname.value"
          caption="本条暖评身份"
          :fixed="!!id"
          :disabled="locked"
          :invalid="identityNotice"
          @configure="editor.openNickname"
          @change="editor.selectIdentity"
          @choosing="choosing = $event"
        />
      </template>
      <template v-if="record || (post && !post.comments_open)" #context>
        <text v-if="record" class="comment-context"
          >记录 {{ record.id.slice(-6) }} {{ replyLabel ? '· 回复 ' + replyLabel : '' }}</text
        >
        <text v-if="record?.profile_nickname_changed" class="ui-copy"
          >资料昵称已变化，请确认本次送审署名</text
        >
        <text v-if="record?.review_result?.decision === 'rejected'" class="ui-copy"
          >你发布的内容含有违规信息</text
        >

        <text
          v-if="record && post && record.parent_content_version !== post.content_version"
          class="ui-copy"
          >原帖已更新，请核对后再发送。</text
        >
        <view v-if="record && !record.post_id">
          <text class="ui-copy">原帖已不可用，不能修改旧暖评或恢复旧串。</text>
          <view v-if="record.recovery_body"
            ><text class="ui-copy">受控脱敏后的安全候选：</text
            ><text class="ui-copy whitespace-pre-wrap">{{ record.recovery_body }}</text></view
          >
          <navigator class="ui-link" url="/pages/whispers/index" open-type="switchTab"
            >另选当前公开帖子，重新填写新暖评</navigator
          >
        </view>
        <text v-else-if="post && !post.comments_open" class="ui-copy">评论已关闭。</text>
      </template>
      <template v-if="error || retryReady || notice" #feedback>
        <AutomaticRead
          scope="WhisperCommentEditor"
          :enabled="
            !!(
              expanded &&
              !post &&
              error &&
              !retryReady &&
              (!page.readStatus.value || page.readStatus.value >= 500)
            )
          "
          :busy="!!locked"
          @read="editor.load(true)"
        />
        <button
          v-if="retryReady"
          class="ui-button ui-button-primary"
          :disabled="writing"
          :loading="isPageActionPending('pages-whispers-comment-editor-button-3')"
          @click="runPageAction(page.retry, 'pages-whispers-comment-editor-button-3')"
        >
          核实本次暖评
        </button>
        <AppNotice :message="notice" kind="info" /><AppNotice
          :message="error"
          :kind="retryReady ? 'uncertain' : 'error'"
        />
      </template>
    </CommentComposer>
  </view>
</template>
<style scoped>
.comment-context {
  display: block;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--theme-muted);
  font-size: 24rpx;
}
</style>

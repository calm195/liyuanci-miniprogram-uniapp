<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { computed, ref, watch } from 'vue'
import AppNotice from '@/components/AppNotice.vue'
import type { useLearningComments } from '@/composables/use-learning-comments'
import type { Offering, CourseDetail } from '@/types/learning'
import { learningCommentStatuses } from '@/types/learning-comments'
import { learningCommentLimit, learningCommentPreviewSize } from '@/utils/learning-comments'
import { displayTime } from '@/utils/time'

const props = defineProps<{
  comments: ReturnType<typeof useLearningComments>
  offering?: Offering
  course?: CourseDetail
  full?: boolean
}>()
const emit = defineEmits<{ openAll: [] }>()
const {
  rows,
  mine,
  total,
  next,
  mayPublish,
  mayWithdraw,
  loading,
  listError,
  transientRead,
  notice,
  actionError,
  uncertain,
  editor,
  draft,
  length,
  pending,
  report,
  reportWrite,
  reported,
  guardDraft,
  load,
  retry,
  compose,
  publish,
  withdraw,
  showReport,
  sendReport,
  verify,
  closeReport,
  confirmation,
  settleConfirmation,
} = props.comments
const prefix = computed(() => (props.course ? 'course' : 'learning'))
const label = computed(() => (props.course ? '课程短评' : '授课体验'))
const discardLabel = computed(() =>
  confirmation.value === 'discard-both' ? '课程短评和授课体验' : label.value,
)
const context = computed(
  () =>
    props.course?.name ||
    [props.offering?.course_name, props.offering?.teacher_name, props.offering?.college_name].join(
      ' · ',
    ),
)
const targetId = computed(() => props.course?.id ?? props.offering?.id)
const editing = computed(() => editor.value?.offeringId === targetId.value)
const showWithdrawn = ref(false)
watch(
  () => [targetId.value, mine.value?.id, mine.value?.status],
  () => {
    showWithdrawn.value = false
  },
)
const ownReceipt = computed(
  () =>
    mine.value &&
    (mine.value.status !== 'published' || !rows.value.some((row) => row.id === mine.value?.id)),
)
const canStart = computed(
  () =>
    mayPublish.value &&
    !pending.value &&
    !editing.value &&
    (!mine.value || ['withdrawn', 'removed'].includes(mine.value.status)),
)
const currentReportWrite = computed(() =>
  report.value && report.value.id === reportWrite.value?.input.id ? reportWrite.value : null,
)
const reportLabel = computed(
  () => report.value?.types.find((type) => type.code === report.value?.code)?.label ?? '请选择',
)
function chooseReport(event: { detail: { value: string | number } }) {
  if (!report.value || currentReportWrite.value) return
  report.value.code = report.value.types[Number(event.detail.value)]?.code ?? ''
  report.value.error = ''
}
</script>

<template>
  <view :id="prefix + '-comments'" class="learning-card learning-comments">
    <view class="experience-row">
      <view class="experience-heading">
        <text class="learning-heading">{{ full ? label + ' · 公开评论' : label }}</text>
        <text v-if="total !== null" :id="prefix + '-comments-total'" class="experience-count">{{
          total
        }}</text>
      </view>
      <button
        v-if="!full && canStart"
        :id="prefix + '-comment-compose'"
        class="learning-primary experience-primary"
        @click="compose()"
      >
        ＋ 写{{ label }}
      </button>
    </view>
    <AppNotice :message="notice" kind="success" />
    <AppNotice :message="actionError" :kind="uncertain ? 'uncertain' : 'error'" />
    <text v-if="total !== null && offering && !offering.can_vote" class="experience-status">
      当前仅可阅读授课体验。
    </text>
    <AppNotice :message="transientRead ? listError : ''" kind="error" floating-only />
    <AutomaticRead
      scope="comments"
      :enabled="!!listError && transientRead"
      :busy="loading || editing || !!pending || !!report"
      @read="retry()"
    />
    <view v-if="listError" class="experience-status">
      <text v-if="!transientRead">{{ listError }}</text>
    </view>
    <text v-else-if="loading && total === null" role="status" class="experience-status">
      正在读取{{ label }}…
    </text>

    <view v-if="!full && editing" :id="prefix + '-comment-editor'" class="experience-editor">
      <text class="experience-editor-title">{{
        (editor?.previousId ? '修改' : '写') + label
      }}</text>
      <text class="learning-meta learning-copy">
        {{ context }}
      </text>
      <text class="experience-label">评论内容</text>
      <textarea
        :id="prefix + '-comment-input'"
        v-model="draft"
        class="experience-input"
        aria-label="评论内容"
        :placeholder="
          course
            ? '聊聊这门课的内容、学习难点或准备建议'
            : '可以聊聊授课节奏、作业反馈，或对你有帮助的教学安排'
        "
        :maxlength="-1"
        :cursor-spacing="40"
        :disabled="!!pending"
      />
      <view class="experience-row">
        <text class="learning-meta">对其他同学匿名</text>
        <text class="learning-meta" :class="{ 'is-error': length > learningCommentLimit }">
          {{ length }} / {{ learningCommentLimit }} 字
        </text>
      </view>
      <text v-if="actionError" class="experience-error">{{ actionError }}</text>
      <view class="experience-actions">
        <button class="ui-button" :disabled="!!pending" @click="guardDraft()">取消</button>
        <button
          v-if="!pending"
          :id="prefix + '-comment-submit'"
          class="learning-primary experience-primary"
          @click="publish()"
        >
          提交评论
        </button>
      </view>
    </view>
    <view
      v-else-if="!full && ownReceipt && mine && (mine.status !== 'withdrawn' || showWithdrawn)"
      :id="prefix + '-comment-mine'"
      class="experience-editor"
    >
      <view class="experience-row">
        <text class="experience-editor-title">我的{{ label }}</text>
        <text class="experience-count">{{ learningCommentStatuses[mine.status] }}</text>
      </view>
      <text
        v-if="['pending', 'published', 'rejected'].includes(mine.status)"
        class="experience-body"
        >{{ mine.body }}</text
      >
      <text
        v-if="mine.reason && ['rejected', 'removed'].includes(mine.status)"
        class="learning-meta learning-copy"
      >
        处理原因 · {{ mine.reason }}
      </text>
      <button
        v-if="mayPublish && mine.status === 'rejected'"
        :id="prefix + '-comment-resubmit'"
        class="experience-link experience-self-action"
        @click="compose(mine)"
      >
        修改后重提
      </button>
      <button
        v-if="mayWithdraw"
        :id="prefix + '-comment-withdraw-receipt'"
        class="experience-link experience-self-action"
        :disabled="!!pending"
        @click="withdraw()"
      >
        撤回
      </button>
    </view>
    <button
      v-if="!full && !editing && mine?.status === 'withdrawn'"
      class="experience-link"
      :aria-expanded="showWithdrawn"
      @click="showWithdrawn = !showWithdrawn"
    >
      {{ showWithdrawn ? '收起本人回执' : '查看本人回执' }}
    </button>
    <button
      v-if="pending"
      :id="prefix + '-comment-verify'"
      class="ui-button experience-verify"
      :loading="pending.sending"
      :disabled="pending.sending"
      @click="verify()"
    >
      {{ pending.sending ? '正在处理' : '核实本次操作' }}
    </button>
    <text v-if="total === 0" class="experience-status">还没有同学分享{{ label }}。</text>
    <view
      v-for="row in rows"
      :id="prefix + '-comment-' + row.id"
      :key="row.id"
      class="experience-comment"
    >
      <view class="experience-row">
        <view class="experience-author">
          <view class="experience-avatar" aria-hidden="true">
            <image src="/static/icons/user.svg" mode="aspectFit" />
          </view>
          <view class="experience-author-meta">
            <text class="experience-author-name">{{ row.is_mine ? '我' : '匿名同学' }}</text>
            <text class="experience-time">{{ displayTime(row.published_at) }}</text>
          </view>
        </view>
        <button
          v-if="row.is_mine && mayWithdraw"
          :id="prefix + '-comment-withdraw-public'"
          class="experience-link"
          :disabled="!!pending"
          @click="withdraw()"
        >
          撤回
        </button>
        <button
          v-else-if="row.can_report && !reported.includes(row.id)"
          :id="prefix + '-comment-report-' + row.id"
          class="experience-link"
          @click="showReport(row.id)"
        >
          举报
        </button>
      </view>
      <text class="experience-body">{{ row.body }}</text>
    </view>
    <button
      v-if="!full && total !== null && total > learningCommentPreviewSize"
      :id="prefix + '-comments-all'"
      class="experience-more"
      @click="emit('openAll')"
    >
      查看全部 {{ total }} 条评论 ›
    </button>
    <button
      v-if="full && next && !listError"
      :id="prefix + '-comments-more'"
      class="experience-more"
      :loading="loading"
      :disabled="loading"
      @click="load(true)"
    >
      继续加载
    </button>

    <view v-if="confirmation" class="experience-overlay">
      <view class="experience-backdrop" aria-hidden="true" @click="settleConfirmation(false)" />
      <view
        class="experience-dialog"
        role="dialog"
        :aria-label="confirmation !== 'withdraw' ? '放弃草稿' : '撤回' + label"
      >
        <text class="experience-editor-title">{{
          confirmation !== 'withdraw' ? '放弃' + discardLabel + '草稿？' : '撤回这条' + label + '？'
        }}</text>
        <text class="learning-meta">{{
          confirmation !== 'withdraw'
            ? discardLabel + '中已输入的文字将被清空。'
            : '撤回后其他同学无法查看，你可以重新撰写。'
        }}</text>
        <view class="experience-actions">
          <button
            :id="prefix + '-comments-confirm-cancel'"
            class="ui-button"
            @click="settleConfirmation(false)"
          >
            {{ confirmation !== 'withdraw' ? '继续编辑' : '取消' }}
          </button>
          <button
            :id="prefix + '-comments-confirm'"
            class="learning-primary experience-primary"
            @click="settleConfirmation(true)"
          >
            {{ confirmation !== 'withdraw' ? '放弃草稿' : '确认撤回' }}
          </button>
        </view>
      </view>
    </view>
    <view v-if="report" class="experience-overlay">
      <view class="experience-backdrop" aria-hidden="true" @click="closeReport()" />
      <view
        :id="prefix + '-comment-report-dialog'"
        class="experience-dialog"
        role="dialog"
        :aria-label="'举报' + label"
      >
        <text class="experience-editor-title">举报{{ label }}</text>
        <text class="learning-meta">请选择举报原因，交由平台核查。</text>
        <text class="experience-label">举报原因</text>
        <text v-if="report.loading" role="status" class="learning-meta">正在读取举报类型…</text>
        <picker
          v-else-if="report.types.length"
          :id="prefix + '-comment-report-reason'"
          :range="report.types"
          range-key="label"
          :disabled="!!currentReportWrite"
          @change="chooseReport"
          ><view class="experience-reason">{{ reportLabel }}</view></picker
        >
        <text v-if="report.error" class="experience-error">{{ report.error }}</text>
        <view class="experience-actions">
          <button class="ui-button" :disabled="currentReportWrite?.sending" @click="closeReport()">
            取消
          </button>
          <AutomaticRead
            scope="types"
            :enabled="!!(!report.types.length && !currentReportWrite)"
            :busy="!!report.loading"
            @read="showReport(report.id)"
          />
          <button
            v-if="report.types.length || currentReportWrite"
            :id="prefix + '-comment-report-submit'"
            class="learning-primary experience-primary"
            :loading="currentReportWrite?.sending"
            :disabled="currentReportWrite?.sending || (!currentReportWrite && !report.code)"
            @click="sendReport()"
          >
            {{ currentReportWrite ? '核实本次举报' : '提交举报' }}
          </button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.learning-comments {
  display: grid;
  gap: 8px;
  padding: 12px;
}
.experience-row,
.experience-heading,
.experience-actions,
.experience-author {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.experience-row {
  justify-content: space-between;
}
.experience-heading,
.experience-author {
  flex-wrap: wrap;
}
.experience-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
}
.experience-count {
  border-radius: 10px;
  padding: 2px 7px;
  color: var(--learn-teal);
  background: var(--learn-mint);
  font-size: 11px;
  font-weight: 650;
}
.experience-editor,
.experience-dialog,
.experience-author-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 2px;
}
.experience-editor,
.experience-dialog {
  gap: 7px;
  padding: 11px;
  border: 1px solid var(--learn-line);
  border-radius: 10px;
  background: var(--learn-hero);
}
.experience-editor-title {
  font-size: 15px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.experience-label,
.experience-author-name {
  font-size: 12px;
  font-weight: 650;
}
.experience-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--learn-mint);
  border: 1px solid var(--learn-line);
  width: 28px;
  height: 28px;
}
.experience-avatar image {
  width: 16px;
  height: 16px;
}
.experience-time {
  font-size: 11px;
  color: var(--learn-sub);
}
.experience-comment {
  border-top: 1px solid var(--learn-line);
  padding: 9px 0 3px;
}
.experience-body {
  display: block;
  margin-top: 5px;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.experience-input,
.experience-reason {
  box-sizing: border-box;
  width: 100%;
  padding: 9px;
  border: 1px solid var(--learn-line);
  border-radius: 7px;
  background: var(--learn-surface);
  color: var(--learn-ink);
  font-size: 14px;
  line-height: 1.5;
}
.experience-input {
  height: 92px;
}
.experience-status {
  padding: 8px 9px;
  border-radius: 7px;
  background: var(--learn-empty);
  color: var(--learn-sub);
  font-size: 12px;
}
.experience-error,
.is-error {
  font-size: 12px;
  color: var(--learn-red);
}
button.experience-link,
button.experience-more {
  width: auto;
  margin: 0;
  padding: 3px 5px;
  min-height: 33px;
  border: 0;
  background: transparent;
  color: var(--learn-teal);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
}
button.experience-link::after,
button.experience-more::after {
  border: 0;
}
button.experience-more {
  width: 100%;
  border-top: 1px solid var(--learn-line);
  border-radius: 0;
}
.experience-self-action {
  align-self: flex-end;
}
.experience-primary,
.experience-verify {
  flex: none;
}
.experience-overlay,
.experience-backdrop {
  position: fixed;
  inset: 0;
}
.experience-overlay {
  z-index: 1600;
  display: grid;
  place-items: center;
  padding: 16px;
}
.experience-backdrop {
  background: rgb(15 41 31 / 35%);
}
.experience-dialog {
  position: relative;
  box-sizing: border-box;
  width: min(350px, 100%);
  padding: 17px;
  background: var(--learn-surface);
}
.experience-dialog .experience-actions {
  margin-top: 6px;
}
</style>

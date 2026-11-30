<script setup lang="ts">
import { useLoginRefresh } from '@/composables/use-login'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import {
  downloadResourceFile,
  findSavedResourceFile,
  saveResourceFile,
  shareResourceFile,
} from '@/api/resource-file'
import { beijingTime } from '@/utils/capsules'
import AppPage from '@/components/AppPage.vue'
import { materialKinds } from '@/types/learning'
import ContentStats from '@/components/ContentStats.vue'
import FavoriteButton from '@/components/FavoriteButton.vue'
import { useContentView } from '@/composables/use-content-view'
import { getResource, getResourceDownload, putResourceFeedback } from '@/api/resources'
import { useResourcePage } from '@/composables/use-resource-page'
import { RequestError } from '@/utils/request'
import { useLearningVotes } from '@/stores/learning-votes'
import type { FeedbackRefresh } from '@/stores/learning-votes'
import { resourceContext } from '@/utils/learning'
import { resourceCommandKey, resourceFeedbackChoices } from '@/utils/resources'
import type { ResourceDetail, ResourceFeedbackKind } from '@/types/resource'
const votes = useLearningVotes()
const id = ref('')
const recordView = useContentView('resource')
const detail = ref<ResourceDetail | null>(null)
const downloadProgress = ref(0)
const downloaded = ref<{ path: string; name: string } | null>(null)
let cancelDownload: (() => void) | undefined
const writing = ref<symbol | null>(null)
let queuedFeedbackRefresh: FeedbackRefresh | undefined
const pending = computed(() => {
  const resource = detail.value
  const command = resource ? votes.feedback[resource.id] : undefined
  return command && command.input.expected_content_version === resource?.content_version
    ? command
    : null
})
function clear() {
  cancelDownload?.()
  cancelDownload = undefined
  downloadProgress.value = 0
  downloaded.value = null
  detail.value = null
  writing.value = null
  queuedFeedbackRefresh = undefined
}
const page = useResourcePage(clear)
const { ready, busy, error, notice, gate, user } = page
const visible = computed(() => ready.value && user.validated && detail.value !== null)
const canFeedback = computed(
  () => visible.value && !!detail.value?.allowed_actions.includes('submit_feedback'),
)
async function load(replace = false) {
  await page.enter(async (active) => {
    const result = await getResource(id.value)
    if (!active()) return
    const file = result.allowed_actions.includes('copy_download') ? result.file : null
    const path = file ? await findSavedResourceFile(file) : null
    if (active()) {
      downloaded.value = file && path ? { path, name: file.name } : null
      detail.value = result
      void recordView(result.id)
      const old = votes.feedback[result.id]
      if (old && old.input.expected_content_version < result.content_version)
        delete votes.feedback[result.id]
    }
  }, replace)
}
async function conflict() {
  const loading = load()
  const active = page.ticket()
  await loading
  if (active()) notice.value = '资料或反馈已变化，请核对最新内容后再次操作。'
}
async function refreshFeedback(refresh: FeedbackRefresh) {
  if (
    refresh.id !== id.value ||
    (detail.value && detail.value.content_version > refresh.contentVersion)
  )
    return
  // 反馈核实只重读详情。正在复制或下载时，等该操作完成再替换页面数据。
  if (writing.value) {
    queuedFeedbackRefresh = refresh
    return
  }
  const loading = load(true)
  const active = page.ticket()
  await loading
  if (!active() || error.value || !visible.value) return
  if (refresh.result === 'conflict') notice.value = '资料或反馈已变化，请核对最新内容后再次操作。'
  else if (
    refresh.result === 'confirmed' &&
    canFeedback.value &&
    detail.value?.content_version === refresh.contentVersion
  )
    notice.value = '反馈已核实。'
}
watch(
  () => votes.feedbackRefresh,
  (refresh) => {
    if (refresh) void refreshFeedback(refresh)
  },
  { flush: 'sync' },
)
async function finishDelivery(operation: symbol) {
  if (writing.value !== operation) return
  writing.value = null
  cancelDownload = undefined
  const refresh = queuedFeedbackRefresh
  queuedFeedbackRefresh = undefined
  if (!refresh) return
  const delivery = { notice: notice.value, error: error.value }
  const loading = refreshFeedback(refresh)
  const active = page.ticket()
  await loading
  if (active() && visible.value && !error.value && (delivery.notice || delivery.error)) {
    notice.value = delivery.notice
    error.value = delivery.error
  }
}
async function copy(linkOnly: boolean) {
  const resource = detail.value
  if (
    !visible.value ||
    !resource ||
    resource.file ||
    busy.value ||
    writing.value ||
    !resource.allowed_actions.includes('copy_download')
  )
    return
  const active = page.ticket()
  const operation = Symbol()
  writing.value = operation
  error.value = ''
  notice.value = ''
  let changed = false
  try {
    const download = await getResourceDownload(resource.id, resource.version)
    if (
      !active() ||
      download.file ||
      detail.value?.id !== resource.id ||
      detail.value.version !== resource.version
    )
      return
    // 每次点击都从当前授权响应取值，不从详情缓存兜底。
    await new Promise<void>((resolve, reject) =>
      uni.setClipboardData({
        data: linkOnly ? download.download_url : download.copy_text,
        showToast: false,
        success: () => resolve(),
        fail: () => reject(new Error('复制失败，请重试。')),
      }),
    )
    if (active()) notice.value = '已复制'
  } catch (failure) {
    if (active()) {
      changed = failure instanceof RequestError && failure.statusCode === 409
      page.fail(failure)
    }
  } finally {
    if (active() && changed) await conflict()
    await finishDelivery(operation)
  }
}
async function downloadFile() {
  const resource = detail.value
  if (
    !visible.value ||
    !resource?.file ||
    busy.value ||
    writing.value ||
    !resource.allowed_actions.includes('copy_download')
  )
    return
  const active = page.ticket()
  const operation = Symbol()
  writing.value = operation
  downloadProgress.value = 0
  error.value = ''
  notice.value = ''
  downloaded.value = null
  try {
    const value = await getResourceDownload(resource.id, resource.version)
    if (!active()) return
    if (value.file?.id !== resource.file.id) throw new Error('资料文件已变化，请刷新后重试。')
    const transfer = downloadResourceFile(value, (percent) => {
      if (active()) downloadProgress.value = percent
    })
    cancelDownload = transfer.cancel
    const tempPath = await transfer.promise
    if (!active()) return
    cancelDownload = undefined
    const path = await saveResourceFile(tempPath, value.file)
    if (!active()) return
    downloaded.value = { path, name: value.file.name }
    notice.value = '文件已保存到微信小程序。'
  } catch (failure) {
    if (active()) page.fail(failure)
  } finally {
    await finishDelivery(operation)
  }
}
async function shareDownloaded() {
  const file = downloaded.value
  if (!file) return
  const active = page.ticket()
  try {
    await shareResourceFile(file.path, file.name)
    if (active()) notice.value = '文件转发操作已完成，请以微信接收结果为准。'
  } catch (failure) {
    if (active()) page.fail(failure)
  }
}
onHide(() => cancelDownload?.())
onUnload(() => cancelDownload?.())
async function submit(kind?: ResourceFeedbackKind) {
  const resource = detail.value
  if (!canFeedback.value || !resource || busy.value || pending.value?.sending) return
  let command = pending.value
  if (kind) {
    if (command || !resourceFeedbackChoices.some((item) => item.kind === kind)) return
    command = {
      id: resource.id,
      key: resourceCommandKey(),
      sending: false,
      input: {
        kind: resource.my_feedback?.kind === kind ? null : kind,
        expected_content_version: resource.content_version,
        expected_feedback_version: resource.my_feedback_version,
      },
    }
  }
  if (!command) return
  const current = { ...command, sending: true }
  votes.feedback[current.id] = current
  const active = page.ticket()
  error.value = ''
  notice.value = ''
  const refresh = { id: current.id, contentVersion: current.input.expected_content_version }
  try {
    const result = await putResourceFeedback(current.id, current.input, current.key)
    if (votes.feedback[current.id]?.key !== current.key) return
    delete votes.feedback[current.id]
    if (!active()) {
      votes.feedbackRefresh = { ...refresh, result: 'confirmed' }
      return
    }
    if (
      detail.value?.id !== result.resource_id ||
      detail.value.content_version !== result.content_version
    )
      return
    detail.value = {
      ...detail.value,
      my_feedback: result.my_feedback,
      my_feedback_version: result.my_feedback_version,
      feedback_summary: result.feedback_summary,
    }
    notice.value = result.my_feedback ? '反馈已记录' : '反馈已取消'
  } catch (failure) {
    if (votes.feedback[current.id]?.key !== current.key) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    if (status >= 400 && status < 500 && ![403, 408, 429].includes(status))
      delete votes.feedback[current.id]
    else votes.feedback[current.id] = { ...current, sending: false }
    if (status === 403 || status === 409 || (status === 404 && !active())) {
      const update: FeedbackRefresh = {
        ...refresh,
        result: status === 409 ? 'conflict' : undefined,
      }
      if (active()) await refreshFeedback(update)
      else votes.feedbackRefresh = update
    } else if (active()) page.fail(failure)
  }
}
onLoad((query) => {
  id.value = typeof query?.id === 'string' ? query.id.toLowerCase() : ''
})
onShow(() => {
  void load()
})
onPullDownRefresh(async () => {
  try {
    if (!writing.value) await load()
  } finally {
    uni.stopPullDownRefresh()
  }
})
useLoginRefresh(() => load())
</script>
<template>
  <AppPage learning responsive-padding>
    <view v-if="gate" class="learning-card"
      ><text class="learning-title">资料详情</text>
      <text class="ui-copy">{{ gate }}</text>
      <LoginLink v-if="!user.isLoggedIn" class="ui-link">微信登录</LoginLink>
      <navigator
        v-else-if="user.user?.verification !== 'verified'"
        class="ui-link"
        url="/pages/verification/index"
        >查看学生认证</navigator
      >
      <navigator class="ui-link" url="/pages/resources/index" open-type="switchTab"
        >返回资料广场</navigator
      >
    </view>
    <AppNotice :message="error" kind="error" />
    <text v-if="busy" class="ui-copy">正在加载资料…</text
    ><AppNotice :message="notice" kind="info" />

    <view v-if="visible && detail" class="learning-stack">
      <view class="learning-card"
        ><text class="learning-tag">{{
          detail.kind ? materialKinds[detail.kind] : detail.category.name
        }}</text
        ><text class="learning-title">{{ detail.title }}</text
        ><text class="learning-meta">{{ resourceContext(detail) }}</text>
        <text class="learning-body learning-copy learning-card-distance">{{
          detail.description || '暂无简介'
        }}</text>
        <view class="learning-actions"
          ><FavoriteButton kind="resource" :target-id="detail.id" :favorited="detail.favorited"
        /></view>
        <view class="learning-detail-info"
          ><ContentStats :views="detail.view_count" /><text class="learning-meta"
            >更新时间 · {{ beijingTime(detail.updated_at) }}（北京时间）</text
          ></view
        ></view
      >
      <view class="learning-section"
        ><text class="learning-heading">获取资料</text
        ><view class="learning-card learning-delivery"
          ><template v-if="detail.file">
            <text class="ui-copy"
              >文件：{{ detail.file.name }}（{{
                (detail.file.size / 1024 / 1024).toFixed(2)
              }}
              MiB）</text
            >
            <button
              v-if="!downloaded && detail.allowed_actions.includes('copy_download')"
              class="ui-button ui-button-primary"
              :disabled="!!writing || busy"
              :loading="isPageActionPending('resource-download')"
              @click="runPageAction(() => downloadFile(), 'resource-download')"
            >
              {{
                isPageActionPending('resource-download')
                  ? downloadProgress === 100
                    ? '正在保存文件…'
                    : `正在下载 ${downloadProgress}%`
                  : '下载并保存资料文件'
              }}
            </button>
            <template v-if="downloaded">
              <text class="ui-copy">已保存到微信小程序</text>
              <text class="ui-copy resource-text" user-select>保存路径：{{ downloaded.path }}</text>
              <text class="ui-copy"
                >此路径仅供微信小程序访问，手机文件管理器无法打开。可将文件转发到微信聊天。</text
              >
              <button
                class="ui-button"
                :loading="isPageActionPending('resource-share')"
                @click="runPageAction(() => shareDownloaded(), 'resource-share')"
              >
                转发文件
              </button>
            </template>
          </template>
          <template v-else>
            <text class="ui-copy resource-text">下载链接：{{ detail.download_url }}</text>
            <text class="ui-copy">提取码：{{ detail.extraction_code ?? '无提取码' }}</text>
            <button
              class="ui-button ui-button-primary"
              :disabled="!!writing || busy || !detail.allowed_actions.includes('copy_download')"
              :loading="isPageActionPending('pages-resources-detail-button-2')"
              @click="runPageAction(() => copy(false), 'pages-resources-detail-button-2')"
            >
              复制下载信息
            </button>
            <button
              class="ui-button"
              :disabled="!!writing || busy || !detail.allowed_actions.includes('copy_download')"
              :loading="isPageActionPending('pages-resources-detail-button-3')"
              @click="runPageAction(() => copy(true), 'pages-resources-detail-button-3')"
            >
              仅复制链接
            </button>
          </template>
        </view> </view
      ><view class="learning-section"
        ><text class="learning-heading">资料反馈</text
        ><view class="learning-card">
          <text v-if="!canFeedback" class="ui-copy">当前允许查看资料，暂不可提交或修改反馈。</text>
          <view class="resource-feedback-actions learning-votes" role="group" aria-label="资料反馈">
            <button
              v-for="option in resourceFeedbackChoices"
              :key="option.kind"
              class="ui-button"
              :disabled="!canFeedback || !!pending || busy"
              :aria-pressed="detail.my_feedback?.kind === option.kind"
              :class="{ 'is-active': detail.my_feedback?.kind === option.kind }"
              :loading="isPageActionPending('pages-resources-detail-button-4' + ':' + option.kind)"
              @click="
                runPageAction(
                  () => submit(option.kind),
                  'pages-resources-detail-button-4' + ':' + option.kind,
                )
              "
            >
              <text>{{ option.label }}</text>
              <text class="resource-feedback-count learning-tally">{{
                detail.feedback_summary?.[option.kind] ?? 0
              }}</text>
            </button>
          </view>
          <text v-if="canFeedback" class="ui-meta">可选一项，再次点击已选项可取消。</text>
          <text v-if="pending && !canFeedback" class="ui-copy"
            >本次反馈暂时无法核实，恢复评价权限后可重试。</text
          ><template v-else-if="pending && !pending.sending"
            ><text class="ui-copy">反馈结果尚未确认，重试将核实同一次提交。</text
            ><button
              class="ui-button"
              :disabled="busy"
              :loading="isPageActionPending('pages-resources-detail-button-6')"
              @click="runPageAction(() => submit(), 'pages-resources-detail-button-6')"
            >
              重试本次反馈
            </button></template
          >
        </view>
      </view></view
    >
  </AppPage>
</template>
<style scoped>
.resource-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.learning-delivery {
  align-items: flex-start;
  gap: 8px;
}
.learning-detail-info {
  margin-top: 8px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
}
</style>

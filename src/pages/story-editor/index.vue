<script setup lang="ts">
import AutomaticRead from '@/components/AutomaticRead.vue'
import { articleTopics } from '@/utils/hashtags'
import EditorHashtagPreview from '@/components/EditorHashtagPreview.vue'
import { useLoginRefresh } from '@/composables/use-login'
import { onPullDownRefresh } from '@dcloudio/uni-app'
import AppPage from '@/components/AppPage.vue'
import PageHeading from '@/components/PageHeading.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { config } from '@/config'
import { useUserStore } from '@/stores/user'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { contentSafetyMessage } from '@/utils/content-safety'
import { getWish } from '@/api/wishes'
import { writeStory, withdrawStory } from '@/api/stories'
import { canStoryAction } from '@/utils/story'
import type { StoryAction } from '@/utils/story'
import type { WishResult } from '@/types/wish'
import { wishStateLabels } from '@/utils/wish'
const user = useUserStore()
const id = ref('')
const wish = ref<WishResult | null>(null)
const body = ref('')
const topics = ref<string[]>([])
const topicEditor = ref<{ finish: () => boolean } | null>(null)
type StoryAttempt = {
  action: StoryAction
  selected: WishResult
  body: string
  topics: string[]
  key: string
  epoch: number
  owner: string
}
const pending = ref<StoryAttempt | null>(null)
const inheritedTopics = computed(() => {
  const source = currentWish.value
  if (!source) return []
  if (source.inherited_topics !== undefined) return source.inherited_topics
  const parent = source.public
  if (!parent) return []
  if (parent.topics !== undefined) return parent.title_topics ?? []
  return articleTopics(parent.title ?? '', '').tags.map((tag) => tag.text)
})
const readFailed = ref(false)
const busy = ref(false)
const writing = ref(false)
const error = ref('')
const notice = ref('')
const readEpoch = ref(-1)
const readOwner = ref('')
let visible = false
let generation = 0
const currentWish = computed(() =>
  readEpoch.value === session.getEpoch() && readOwner.value === user.user?.id && user.validated
    ? wish.value
    : null,
)
function allowed(action: StoryAction) {
  return (
    readEpoch.value === session.getEpoch() &&
    !config.useMock &&
    config.wishWritesReady &&
    canStoryAction(user.user, user.validated, currentWish.value, id.value, action)
  )
}
function clear() {
  wish.value = null
  body.value = ''
  topics.value = []
  pending.value = null
  readEpoch.value = -1
  readOwner.value = ''
}
async function load() {
  if (writing.value || busy.value) return
  readFailed.value = false
  const current = ++generation
  const epoch = session.getEpoch()
  const owner = user.user?.id
  const active = () =>
    visible && current === generation && epoch === session.getEpoch() && owner === user.user?.id
  error.value = ''
  if (config.useMock || !session.getToken() || !id.value) {
    error.value = config.useMock ? '故事管理需连接真实服务。' : '请登录后从我的心愿进入故事管理。'
    return
  }
  busy.value = true
  try {
    await user.refresh(false, true)
    if (!active()) return
    const result = await getWish(id.value)
    if (!active()) return
    if (result.id !== id.value || !result.own_content || result.privacy_review_required) {
      clear()
      error.value = '当前不可管理故事。'
      return
    }
    wish.value = result
    topics.value = [...(result.story_topics ?? [])]
    if (
      pending.value &&
      (pending.value.selected.version !== result.version ||
        !canStoryAction(user.user, user.validated, result, id.value, pending.value.action))
    )
      pending.value = null
    if (pending.value) {
      body.value = pending.value.body
      topics.value = [...pending.value.topics]
    }
    readEpoch.value = epoch
    readOwner.value = owner || ''
  } catch (failure) {
    if (!active()) return
    const status = failure instanceof RequestError ? failure.statusCode : 0
    // 核实请求也可能断网。仅在同一会话内暂存原请求，恢复读取权限后才显示。
    if (pending.value && (!status || status >= 500 || status === 408 || status === 429)) {
      wish.value = null
      readEpoch.value = -1
      readOwner.value = ''
    } else clear()
    readFailed.value = !status || status >= 500 || status === 408 || status === 429
    error.value = '故事状态暂不可读取，请检查登录资格。'
  } finally {
    if (current === generation) busy.value = false
  }
}
function confirm(action: StoryAction): Promise<boolean> {
  return new Promise((resolve) =>
    uni.showModal({
      title: action === 'withdraw' ? '撤回故事' : '提交还愿故事',
      content:
        action === 'withdraw'
          ? '故事将停止公开，心愿仍为已还愿。是否继续？'
          : action === 'submit'
            ? '提交成功后心愿即为已还愿，故事需审核通过后公开。是否继续？'
            : '将以新正文替换故事并重新审核，旧版停止公开，心愿仍为已还愿。是否继续？',
      success: (result) => resolve(result.confirm),
      fail: () => resolve(false),
    }),
  )
}
async function act(action: StoryAction, retry = false) {
  if (busy.value || writing.value || !allowed(action) || !!pending.value !== retry) return
  if (action !== 'withdraw' && topicEditor.value?.finish() === false) return
  if (action !== 'withdraw' && !body.value.trim()) {
    error.value = '请填写非空白的故事正文。'
    return
  }
  const selected = currentWish.value!
  const epoch = session.getEpoch()
  const owner = user.user?.id || ''
  const current = generation
  const active = () =>
    visible && current === generation && epoch === session.getEpoch() && owner === user.user?.id
  const attempt = pending.value ?? {
    action,
    selected,
    body: body.value,
    topics: [...topics.value],
    epoch,
    owner,
    key: `story-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  }
  if (
    attempt.action !== action ||
    attempt.selected.version !== selected.version ||
    attempt.epoch !== epoch ||
    attempt.owner !== owner
  )
    return
  writing.value = true
  error.value = ''
  notice.value = ''
  let refresh = false
  let preserve = false
  try {
    if (
      (!retry && !(await confirm(action))) ||
      !active() ||
      currentWish.value !== selected ||
      !allowed(action)
    )
      return
    if (action === 'withdraw') await withdrawStory(attempt.selected, attempt.key)
    else {
      const result = await writeStory(
        attempt.selected,
        attempt.body,
        action === 'update',
        attempt.key,
        attempt.topics,
      )
      if (
        result.id !== id.value ||
        result.status !== 'pending_review' ||
        result.wish_state !== 'fulfilled'
      )
        throw new Error('故事回执无效')
    }
    if (!active()) return
    pending.value = null
    refresh = true
    notice.value =
      action === 'withdraw' ? '撤回已受理，心愿仍为已还愿。' : '故事已受理，审核通过后才会公开。'
  } catch (failure) {
    if (!active()) return
    const safetyMessage = contentSafetyMessage(failure)
    if (safetyMessage) {
      pending.value = null
      error.value = safetyMessage
      return
    }
    const status = failure instanceof RequestError ? failure.statusCode : 0
    refresh = true
    preserve = true
    if (status >= 400 && status < 500 && ![408, 429].includes(status)) {
      pending.value = null
      notice.value =
        status === 409
          ? '状态或版本已变化，已重新读取；请确认后手动操作。'
          : '操作未完成，请核对当前状态。'
    } else {
      pending.value = attempt
      notice.value = '操作结果尚未确认，请以重新读取的状态为准。'
    }
  } finally {
    if (active()) {
      writing.value = false
      if (refresh) {
        if (!preserve) body.value = ''
        await load()
        if (
          preserve &&
          epoch === session.getEpoch() &&
          owner === user.user?.id &&
          visible &&
          allowed(action)
        ) {
          body.value = attempt.body
          topics.value = [...attempt.topics]
        }
      }
    }
  }
}
function leave() {
  visible = false
  generation++
  clear()
  busy.value = false
  writing.value = false
  error.value = ''
  notice.value = ''
}
watch(
  () => user.user?.id,
  () => {
    generation++
    clear()
    busy.value = false
    writing.value = false
  },
  { flush: 'sync' },
)
onLoad((query) => {
  id.value = typeof query?.wishId === 'string' ? query.wishId : ''
})
onShow(() => {
  visible = true
  void load()
})
onHide(leave)
onUnload(leave)
onPullDownRefresh(async () => {
  try {
    const draft = body.value
    const words = [...topics.value]
    const epoch = session.getEpoch()
    await load()
    if (
      epoch === session.getEpoch() &&
      currentWish.value &&
      (allowed('submit') || allowed('update'))
    ) {
      body.value = draft
      topics.value = words
    }
  } finally {
    uni.stopPullDownRefresh()
  }
})
useLoginRefresh(() => load())
</script>
<template>
  <AppPage responsive-padding>
    <PageHeading title="我的还愿故事" description="写下这段经历，也把善意留给后来的人。" />

    <text v-if="busy" class="ui-copy">加载中…</text>

    <view v-if="currentWish" class="ui-section ui-stack">
      <text class="ui-copy">心愿状态：{{ wishStateLabels[currentWish.current_state] }}</text>
      <template v-if="currentWish.story_review_result">
        <text class="ui-copy"
          >故事审核：{{
            { pending: '审核中', approved: '已通过', rejected: '未通过' }[
              currentWish.story_review_result.decision
            ]
          }}</text
        >
        <text v-if="currentWish.story_review_result?.decision === 'rejected'" class="ui-copy"
          >你发布的内容含有违规信息</text
        >
      </template>
      <text class="ui-copy">审核通过与当前公开状态可能不同，请以公开故事入口为准。</text>
      <navigator
        v-if="currentWish.current_state === 'fulfilled'"
        class="ui-link"
        :url="`/pages/stories/index?id=${encodeURIComponent(id)}`"
        >查看当前公开故事</navigator
      >
      <template v-if="allowed('submit') || allowed('update')">
        <text class="ui-copy"
          >请填写完整故事正文；已提交的非公开原文不会在此恢复。修改会替换全文并重新审核。</text
        >
        <EditorHashtagPreview
          ref="topicEditor"
          v-model:body="body"
          v-model:topics="topics"
          id-prefix="story"
          :inherited-topics="inheritedTopics"
          body-placeholder="写下你的还愿故事"
          :disabled="busy || writing || !!pending"
        />
        <button
          v-if="allowed('submit')"
          class="ui-button"
          :disabled="busy || writing || !!pending"
          :loading="isPageActionPending('pages-story-editor-index-button-2')"
          @click="runPageAction(() => act('submit'), 'pages-story-editor-index-button-2')"
        >
          提交还愿故事
        </button>
        <button
          v-if="allowed('update')"
          class="ui-button"
          :disabled="busy || writing || !!pending"
          :loading="isPageActionPending('pages-story-editor-index-button-3')"
          @click="runPageAction(() => act('update'), 'pages-story-editor-index-button-3')"
        >
          提交故事新版本
        </button>
      </template>
      <button
        v-if="allowed('withdraw')"
        class="ui-button"
        :disabled="busy || writing || !!pending"
        :loading="isPageActionPending('pages-story-editor-index-button-4')"
        @click="runPageAction(() => act('withdraw'), 'pages-story-editor-index-button-4')"
      >
        撤回故事
      </button>
      <button
        v-if="pending && allowed(pending.action)"
        class="ui-button ui-button-primary"
        :disabled="busy || writing"
        :loading="isPageActionPending('story-retry')"
        @click="runPageAction(() => pending && act(pending.action, true), 'story-retry')"
      >
        使用原请求重试
      </button>
    </view>
    <AppNotice :message="notice" kind="info" />
    <AppNotice :message="error" kind="error" />
  </AppPage>
  <AutomaticRead :enabled="readFailed && !currentWish" :busy="busy || writing" @read="load()" />
</template>

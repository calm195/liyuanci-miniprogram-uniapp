<script setup lang="ts">
import { computed, ref } from 'vue'
import CommentIdentity from '@/components/CommentIdentity.vue'
import { useCommentIdentity } from '@/stores/comment-identity'
import type { IdentityInput } from '@/types/whispers'
import AppSheet from '@/components/AppSheet.vue'
import { interactionKey } from '@/api/interactions'
import {
  taskCommand,
  uploadFeedback,
  releaseBoxImage,
  boxFailure,
  type BoxAction,
  type BoxCommand,
} from '@/api/task-box'
import { validBoxBody } from '@/utils/task-box'
import { useBoxScope } from '@/composables/use-box-scope'
import { contentImageMaxBytes, minImageUploadBytes } from '@/utils/image-upload'
import type { MediaUploadRecovery } from '@/utils/media-upload'
import type { BoxReceipt } from '@/types/task-box'

const props = defineProps<{
  action: BoxAction
  target: BoxReceipt
  text: string
  owner: boolean
  initial: string
  busy: boolean
  error: string
}>()
const emit = defineEmits<{ close: []; submit: [command: BoxCommand]; picking: [value: boolean] }>()
const titles = {
  reply: '回复任务',
  edit: '修改任务',
  withdraw: '撤回任务',
  withdrawReply: '撤回回复',
  feedback: '反馈完成',
  withdrawFeedback: '撤回完成反馈',
  report: '举报内容',
}
const withdrawal = computed(
  () =>
    props.action === 'withdraw' ||
    props.action === 'withdrawReply' ||
    props.action === 'withdrawFeedback',
)
const identityStore = useCommentIdentity()
const signReply = props.action === 'reply' && !props.owner
const identity = ref<IdentityInput>({ mode: 'anonymous' })
const choosing = ref(false)
const body = ref(props.initial)
const issue = ref('')
const picking = ref(false)
const uploading = ref(false)
const locked = computed(() => props.busy || uploading.value || picking.value)
type Photo = {
  path: string
  digest?: string
  key: string
  recovery: MediaUploadRecovery
  id?: string
}
const photos = ref<Photo[]>([])
const pendingPhoto = computed(() => photos.value.some((photo) => !!photo.recovery.pending))
const scope = useBoxScope(
  () => {
    if (signReply) void prepareIdentity()
  },
  () => {
    body.value = ''
    identity.value = { mode: 'anonymous' }
    choosing.value = false
    photos.value.forEach((photo) => releaseBoxImage(photo.path))
    photos.value = []
    emit('picking', false)
  },
  () => picking.value,
)
async function prepareIdentity() {
  const active = scope.active()
  await identityStore.refresh()
  if (active()) identity.value = identityStore.preference
}
function configure(target?: string) {
  uni.navigateTo({
    url: target === 'profile' ? '/pages/settings/index' : '/pages/whispers/settings?rename=1',
  })
}
function removePhoto(index: number) {
  if (locked.value) return
  const [photo] = photos.value.splice(index, 1)
  if (photo) releaseBoxImage(photo.path)
}
async function choose() {
  if (locked.value || photos.value.length >= 3) return
  const active = scope.active()
  picking.value = true
  emit('picking', true)
  issue.value = ''
  try {
    const result = await uni.chooseImage({
      count: 3 - photos.value.length,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
    })
    const paths = Array.isArray(result.tempFilePaths) ? result.tempFilePaths : []
    for (const path of new Set(paths)) {
      if (!active() || photos.value.length >= 3) {
        if (!photos.value.some((p) => p.path === path)) releaseBoxImage(path)
        continue
      }
      if (photos.value.some((p) => p.path === path)) {
        issue.value = '请勿重复选择同一张图片。'
        continue
      }
      const info = await uni.getFileInfo({ filePath: path }).catch(() => null)
      if (!active()) {
        releaseBoxImage(path)
        continue
      }
      if (!info || info.size < minImageUploadBytes || info.size > contentImageMaxBytes) {
        releaseBoxImage(path)
        issue.value = '请选择大于 2 KB 且不超过 4 MiB 的图片。'
        continue
      }
      if (info.digest && photos.value.some((p) => p.digest === info.digest)) {
        releaseBoxImage(path)
        issue.value = '请勿重复选择同一张图片。'
        continue
      }
      photos.value.push({ path, digest: info.digest, key: interactionKey(), recovery: {} })
    }
  } catch (e) {
    if (active() && !String((e as { errMsg?: string })?.errMsg).includes('cancel'))
      issue.value = '图片选择失败，请重新选择。'
  } finally {
    if (active()) {
      picking.value = false
      emit('picking', false)
    }
  }
}
async function submit() {
  if (locked.value || choosing.value) return
  if (!withdrawal.value && !validBoxBody(body.value)) {
    issue.value = '请填写 1–500 字的文字。'
    return
  }
  const active = scope.active()
  issue.value = ''
  uploading.value = true
  try {
    let signer
    if (signReply) {
      const preview = identityStore.candidates?.profile_version
      if (!preview || identityStore.issue(identity.value)) {
        issue.value = identityStore.issue(identity.value) || '请重新核对署名。'
        return
      }
      try {
        if (!(await identityStore.ready('wish', preview, true, 'taskReply')))
          throw new Error('评论暂不可用。')
      } catch (e) {
        if (active()) issue.value = e instanceof Error ? e.message : '请重新核对署名。'
        return
      }
      if (!active()) return
      issue.value = identityStore.issue(identity.value)
      if (issue.value) return
      signer = { identity: identity.value, expected_profile_version: preview }
    }
    const ids: string[] = []
    for (const photo of photos.value) {
      if (!photo.id) {
        const uploaded = await uploadFeedback(photo.path, props.target, photo.key, {
          active,
          recovery: photo.recovery,
        })
        if (!active()) return
        photo.id = uploaded.id
      }
      if (ids.includes(photo.id)) {
        issue.value = '图片重复，请移除后再试。'
        return
      }
      ids.push(photo.id)
    }
    if (active())
      emit(
        'submit',
        taskCommand(props.action, props.target, interactionKey(), body.value, ids, signer),
      )
  } catch (e) {
    if (active()) issue.value = boxFailure(e)
  } finally {
    if (active()) uploading.value = false
  }
}
</script>
<template>
  <AppSheet :title="titles[action]" :busy="locked" @close="emit('close')">
    <view class="ui-stack">
      <text v-if="text" class="ui-copy">{{ text }}</text>
      <text v-if="action === 'edit'" class="ui-copy"
        >修改会使原完成反馈失效。类别保持不变，通过审核后重新展示。</text
      >
      <text v-if="withdrawal" class="ui-copy">{{
        action === 'withdraw'
          ? '撤回后这条任务及关联反馈将不再公开。'
          : action === 'withdrawReply'
            ? '撤回后这条回复将不再公开。'
            : '撤回后图文与完成标记将一并撤下。'
      }}</text>
      <textarea
        v-else
        v-model="body"
        class="ui-textarea"
        :disabled="locked"
        :maxlength="-1"
        :placeholder="
          action === 'report'
            ? '请说明举报原因'
            : action === 'feedback'
              ? '写下你的完成感言，文字必填'
              : '请输入内容，最多 500 字'
        "
      />
      <CommentIdentity
        v-if="signReply"
        :identity="identity"
        caption="回复署名"
        task
        :disabled="locked"
        @change="identity = $event"
        @choosing="choosing = $event"
        @configure="configure"
      />
      <text v-else-if="action === 'reply'" class="ui-meta">本次以愿主身份回复。</text>
      <template v-if="action === 'feedback'">
        <text class="ui-meta">可附 0–3 张图，图文全部通过审核后公开。</text>
        <view class="box-images">
          <view v-for="(photo, i) in photos" :key="photo.key" class="photo">
            <image mode="aspectFill" :src="photo.path" />
            <button class="ui-link" :disabled="locked" @click="removePhoto(i)">移除</button>
          </view>
        </view>
        <button v-if="photos.length < 3" class="ui-button" :disabled="locked" @click="choose">
          添加图片
        </button>
      </template>
      <AppNotice :message="issue || error" kind="error" />
      <button
        class="ui-button ui-button-primary"
        :disabled="locked || choosing"
        :loading="isPageActionPending('box-action')"
        @click="runPageAction(submit, 'box-action')"
      >
        {{
          withdrawal
            ? '确认撤回'
            : action === 'report'
              ? '提交举报'
              : pendingPhoto
                ? '重试原图并提交'
                : '提交审核'
        }}
      </button>
    </view>
  </AppSheet>
</template>
<style scoped>
.box-images {
  display: flex;
  gap: 16rpx;
}
.photo {
  width: 30%;
}
.photo image {
  width: 100%;
  height: 170rpx;
  border-radius: 16rpx;
}
</style>

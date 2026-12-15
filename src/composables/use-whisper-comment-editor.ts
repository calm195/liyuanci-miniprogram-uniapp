import { useCommentIdentity } from '@/stores/comment-identity'
import { computed, ref } from 'vue'
import { callWhisper } from '@/api/whispers'
import { session } from '@/utils/session'
import { useWhispersStore } from '@/stores/whispers'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useUserStore } from '@/stores/user'
import { useCommentRecovery } from '@/stores/comment-recovery'
import {
  readCommentIdentityPreference,
  saveCommentIdentityPreference,
} from '@/utils/whisper-comment-preference'
import { useWhisperPage } from '@/composables/use-whisper-page'
import { canWhisperAction, whisperKey } from '@/utils/whispers'
import { identityFor, whisperTagsDraft, whisperText } from '@/utils/whisper-content'
import type { WhisperTagsDraft } from '@/utils/whisper-content'
import type { IdentityInput, NicknameState, OwnerComment, PublicPost } from '@/types/whispers'

export function useWhisperCommentEditor(
  openingVerification?: () => boolean,
  onAccepted?: (result: OwnerComment) => Promise<void> | void,
  recoverOnDetail = false,
) {
  const module = useWhispersStore()
  const identities = useCommentIdentity()
  const choosing = ref(false)
  const replyLabel = ref('')
  const returningNickname = ref(false)
  let inSettings = false
  function openNickname(target?: string) {
    if (locked.value || id.value || !session.getToken()) return
    inSettings = true
    uni.hideKeyboard?.()
    uni.navigateTo({
      url: target === 'profile' ? '/pages/settings/index' : '/pages/whispers/settings?rename=1',
      fail: () => {
        inSettings = false
        error.value = '无法打开昵称设置，请重试。'
      },
    })
  }
  async function resumeNickname() {
    if (!inSettings) return
    inSettings = false
    returningNickname.value = true
    expanded.value = true
    await load(true)
  }
  function reopen() {
    expanded.value = true
  }
  function cancel() {
    if (locked.value) return
    expanded.value = false
    id.value = ''
    rootId.value = ''
    replyId.value = ''
    page.reset()
  }
  const verifying = ref(false)
  function selectIdentity(selection: IdentityInput) {
    identitySnapshot.value = selection
    applyIdentity(selection)
    identityNotice.value = ''
    error.value = ''
  }
  const publishingPolicy = useContentPublishingPolicyStore()
  const user = useUserStore()
  const recovery = useCommentRecovery()
  const id = ref('')
  const postId = ref('')
  const rootId = ref('')
  const replyId = ref('')
  const record = ref<OwnerComment | null>(null)
  const post = ref<PublicPost | null>(null)
  const body = ref('')
  const mode = ref<IdentityInput['mode']>('anonymous')
  const tags = ref(whisperTagsDraft())
  const nickname = ref<NicknameState | null>(null)
  const identityNotice = ref('')
  const identitySnapshot = ref<IdentityInput | null>(null)
  const expanded = ref(false)
  const anchor = ref('')
  function clear() {
    returningNickname.value = false
    inSettings = false
    mayRetarget = false
    replyLabel.value = ''
    record.value = null
    post.value = null
    body.value = ''
    mode.value = 'anonymous'
    tags.value = whisperTagsDraft()
    nickname.value = null
    identityNotice.value = ''
    identitySnapshot.value = null
    anchor.value = ''
  }
  let mayRetarget = false
  const page = useWhisperPage(clear, undefined, {
    onNotAccepted: () => {
      if (id.value) {
        void Promise.resolve().then(() => load(true))
        return
      }
      mayRetarget = true
      replyLabel.value = ''
    },
    preserveCommentDraft: true,
    openingVerification: () => inSettings || !!openingVerification?.(),
    onPendingChange: (pending) => {
      if (!recoverOnDetail || !postId.value) return
      if (pending) recovery.whispers[postId.value] = pending
      else delete recovery.whispers[postId.value]
    },
    onVerificationRequired: async () => {
      await Promise.all([publishingPolicy.refresh(), user.refresh(false, true).catch(() => {})])
    },
  })
  const { busy, writing, error, notice, retryReady } = page
  const locked = computed(() => busy.value || writing.value || retryReady.value || verifying.value)
  const needsVerification = computed(
    () =>
      user.validated &&
      !!user.user &&
      !user.user.penalty_notice &&
      user.user.verification !== 'verified' &&
      publishingPolicy.requiresVerification('comment'),
  )
  const canSubmit = computed(
    () =>
      user.validated &&
      !!user.user &&
      !!module.config?.enabled &&
      !needsVerification.value &&
      !identities.upgrade('whisper') &&
      !!post.value?.comments_open &&
      canWhisperAction('PublicPost', post.value, 'whisperCommentCreate') &&
      (id.value
        ? !!record.value &&
          record.value.post_id === post.value.id &&
          canWhisperAction('OwnerComment', record.value, 'whisperCommentUpdate')
        : true),
  )
  function applyIdentity(identity?: IdentityInput | null) {
    mode.value = identity?.mode ?? 'anonymous'
    tags.value = whisperTagsDraft(identity)
  }
  function saveIdentity(nextMode: IdentityInput['mode'], nextTags: WhisperTagsDraft) {
    if (id.value || locked.value || !canSubmit.value || !session.getToken()) return false
    try {
      const identity = saveCommentIdentityPreference(
        user.user?.id,
        nextMode,
        nextTags,
        module.config,
        nickname.value,
      )
      identitySnapshot.value = identity
      applyIdentity(identity)
      identityNotice.value = ''
      error.value = ''
      notice.value = ''
      return true
    } catch (failure) {
      error.value = failure instanceof Error ? failure.message : '评论身份未保存，请重试。'
      return false
    }
  }
  async function accept(result: OwnerComment) {
    if ((id.value && result.id !== id.value) || result.post_id !== post.value?.id)
      throw new Error('返回的暖评目标不匹配，请刷新。')
    const message = '暖评已发送'
    expanded.value = false
    id.value = ''
    rootId.value = ''
    replyId.value = ''
    clear()
    notice.value = message
    if (typeof uni !== 'undefined') {
      uni.hideKeyboard?.()
      uni.$emit?.('app:notice', { message, kind: 'success' })
    }
    await onAccepted?.(result)
  }
  async function load(preserveDraft = false) {
    const draft = preserveDraft
      ? {
          body: body.value,
          mode: mode.value,
          tags: { ...tags.value },
          version: record.value?.version,
        }
      : null
    await page.read(async (active) => {
      if (!session.getToken()) throw new Error('请先登录再填写暖评。')
      if (!user.validated || !user.user) throw new Error('账号资料尚未确认，请稍后重试。')
      await Promise.all([publishingPolicy.refresh(), module.refresh(false), identities.refresh()])
      if (!active()) return
      if (!module.config?.enabled) throw new Error('悄悄话尚未开放或当前不可用。')
      if (id.value) {
        const own = await callWhisper('whisperOwnCommentGet', { path: { comment_id: id.value } })
        if (!active()) return
        if (own.id !== id.value) throw new Error('本人暖评目标不匹配。')
        record.value = own
        rootId.value = own.root_comment_id ?? ''
        replyId.value = own.reply_to_comment_id ?? ''
        // 已删父帖不采用路由里的替代ID；安全候选只能另选帖子重新填写新评论。
        if (!own.post_id) {
          post.value = null
          body.value = ''
          nickname.value = null
          return
        }
        postId.value = own.post_id
        body.value = own.body ?? ''
        applyIdentity(own.identity_input)
        identitySnapshot.value = own.identity_input
        replyLabel.value = own.reply_to_label || ''
        if (
          draft &&
          own.body !== null &&
          (canWhisperAction('OwnerComment', own, 'whisperCommentUpdate') || needsVerification.value)
        ) {
          body.value = draft.body
          mode.value = draft.mode
          tags.value = draft.tags
          if (draft.version !== undefined && own.version !== draft.version)
            notice.value = '评论状态已变化，请核对后再提交。'
        }
      }
      const parent = await callWhisper('whisperPostGet', { path: { post_id: postId.value } })
      if (!active()) return
      if (parent.id !== postId.value) throw new Error('父帖目标不匹配。')
      post.value = parent
      try {
        const result = await callWhisper('whisperNicknameGet', {})
        if (active()) nickname.value = result
      } catch {
        if (active()) nickname.value = null
      }
      if (!active()) return
      if (!id.value) {
        if (draft && identitySnapshot.value) return
        const saved = identities.candidates
          ? { identity: identities.preference, notice: identities.warning }
          : readCommentIdentityPreference(user.user?.id, module.config, nickname.value)
        identitySnapshot.value = saved.identity
        applyIdentity(saved.identity)
        identityNotice.value = saved.notice
      } else {
        const original = record.value?.identity_input
        identityNotice.value =
          original?.mode === 'named' &&
          original.nickname_version !== nickname.value?.active?.nickname_version
            ? '原评论昵称已变化，暂不能修改；可以撤回后重新评论。'
            : original?.mode === 'semi' &&
                original.dictionary_version !== module.config?.grade_dictionary.version
              ? '原评论身份标签已变化，暂不能修改；可以撤回后重新评论。'
              : ''
      }
    })
  }
  async function submit() {
    if (locked.value || !canSubmit.value || !post.value) return
    try {
      const original = record.value ? record.value.identity_input : identitySnapshot.value
      // 修改旧评论继续使用原身份，昵称换版不能悄悄改为另一个名字。
      if (record.value && !original) throw new Error('原评论身份暂不可用，请刷新后重试。')
      if (!original) throw new Error('评论身份尚未读取，请刷新后重试。')
      if (
        original?.mode === 'named' &&
        original.nickname_version !== nickname.value?.active?.nickname_version
      )
        throw new Error(
          record.value
            ? '原评论昵称已变化，暂不能修改；可以撤回后重新评论。'
            : '评论身份已变化，请重新读取后再发送。',
        )
      if (
        original?.mode === 'semi' &&
        original.dictionary_version !== module.config?.grade_dictionary.version
      )
        throw new Error(
          record.value
            ? '原评论身份标签已变化，暂不能修改；可以撤回后重新评论。'
            : '评论身份已变化，请重新读取后再发送。',
        )
      const identity = original
        ? identityFor(original.mode, whisperTagsDraft(original), module.config, nickname.value)
        : identityFor(mode.value, tags.value, module.config, nickname.value)
      if (identityNotice.value || choosing.value)
        throw new Error(identityNotice.value || '请选择至少一项')
      const text = whisperText(body.value)
      const epoch = session.getEpoch()
      const preview = identities.caps?.whisper.write
        ? identities.candidates?.profile_version
        : undefined
      verifying.value = true
      const enabled = await identities.ready('whisper', preview)
      if (epoch !== session.getEpoch() || !post.value || !canSubmit.value) return
      if (enabled) {
        const issue = identities.issue(identity)
        if (issue) throw new Error(issue)
        if (record.value && identity.mode === 'semi') {
          await identities.confirmEdit(record.value, preview)
          if (epoch !== session.getEpoch() || !post.value || !canSubmit.value) return
        }
      }
      const data = {
        ...(enabled ? { expected_profile_version: preview } : {}),
        body: text,
        identity,
        expected_post_version: post.value.version,
        expected_comments_epoch: post.value.comments_epoch,
        ...(rootId.value
          ? { root_comment_id: rootId.value, reply_to_comment_id: replyId.value }
          : {}),
      }
      if (record.value)
        await page.write(
          'whisperCommentUpdate',
          {
            path: { comment_id: record.value.id },
            data: { ...data, expected_version: record.value.version },
            key: whisperKey(),
          },
          accept,
          () => load(true),
        )
      else
        await page.write(
          'whisperCommentCreate',
          {
            path: { post_id: post.value.id },
            data,
            key: whisperKey(),
          },
          accept,
          () => load(true),
        )
    } catch (failure) {
      error.value = failure instanceof Error ? failure.message : '请核对暖评与身份选择。'
    } finally {
      verifying.value = false
    }
  }

  async function open(target: {
    postId: string
    id?: string
    rootId?: string
    replyId?: string
    replyLabel?: string
  }) {
    expanded.value = true
    if (locked.value) return
    const same =
      postId.value === target.postId &&
      id.value === (target.id ?? '') &&
      rootId.value === (target.rootId ?? '') &&
      replyId.value === (target.replyId ?? '')
    if (same && post.value) return
    if (mayRetarget && postId.value === target.postId && !id.value && !target.id) {
      rootId.value = target.rootId ?? ''
      replyId.value = target.replyId ?? ''
      replyLabel.value = target.replyLabel ?? ''
      await load(true)
      return
    }
    if (body.value.trim() && body.value !== (record.value?.body ?? '')) {
      const confirmed = await new Promise<boolean>((resolve) =>
        uni.showModal({
          title: '保留当前回复？',
          content: '切换回复对象会放弃当前未发送内容。',
          confirmText: '放弃并切换',
          cancelText: '继续编辑',
          success: (result) => resolve(result.confirm),
          fail: () => resolve(false),
        }),
      )
      if (!confirmed || locked.value) return
    }
    page.reset()
    id.value = target.id ?? ''
    postId.value = target.postId
    replyLabel.value = target.replyLabel || ''
    rootId.value = target.rootId ?? ''
    replyId.value = target.replyId ?? ''
    await load()
  }
  function setAnchor(value: string) {
    anchor.value = value
  }
  function close() {
    expanded.value = false
  }
  function discard(post: string) {
    delete recovery.whispers[post]
    if (post === postId.value) {
      expanded.value = false
      page.reset()
    }
  }
  function restoreForPost(parent: PublicPost) {
    const pending = recovery.whispers[parent.id]
    if (!recoverOnDetail || !pending || page.writing.value || page.retryReady.value) return
    postId.value = parent.id
    id.value =
      pending.operation === 'whisperCommentUpdate'
        ? (pending.input as import('@/types/whispers').WhisperInputs['whisperCommentUpdate']).path
            .comment_id
        : ''
    rootId.value = ''
    replyId.value = ''
    post.value = parent
    expanded.value = true
    if (
      pending.operation === 'whisperCommentCreate' ||
      pending.operation === 'whisperCommentUpdate'
    ) {
      const data = (
        pending.input as import('@/types/whispers').WhisperInputs['whisperCommentCreate']
      ).data
      body.value = data.body
      rootId.value = data.root_comment_id || ''
      replyId.value = data.reply_to_comment_id || ''
      selectIdentity(data.identity)
    }
    page.restorePending(pending, (result) => accept(result as OwnerComment), load)
  }
  page.onRefresh(() => (expanded.value ? load(true) : Promise.resolve()))
  return {
    module,
    openNickname,
    resumeNickname,
    returningNickname,
    reopen,
    cancel,
    identitySnapshot,
    selectIdentity,
    choosing,
    replyLabel,
    identities,
    needsVerification,
    id,
    postId,
    rootId,
    replyId,
    record,
    post,
    body,
    mode,
    tags,
    nickname,
    identityNotice,
    expanded,
    anchor,
    setAnchor,
    page,
    busy,
    writing,
    error,
    notice,
    retryReady,
    locked,
    canSubmit,
    saveIdentity,
    open,
    close,
    discard,
    restoreForPost,
    load,
    submit,
  }
}

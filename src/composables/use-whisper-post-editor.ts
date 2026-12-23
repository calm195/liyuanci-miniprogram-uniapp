import { ref, computed } from 'vue'
import { editableArticle } from '@/utils/topic-editor'
import { session } from '@/utils/session'
import { callWhisper } from '@/api/whispers'
import { useContentPublishingPolicyStore } from '@/stores/content-publishing-policy'
import { useWhispersStore } from '@/stores/whispers'
import { useWhisperPage } from '@/composables/use-whisper-page'
import { useContentDraft } from '@/composables/use-content-draft'
import { useUserStore } from '@/stores/user'
import { canWhisperAction, whisperKey } from '@/utils/whispers'
import { identityFor, whisperTagsDraft, whisperText, whisperStates } from '@/utils/whisper-content'
import type { IdentityInput, NicknameState, OwnerPost } from '@/types/whispers'

export function useWhisperPostEditor(openingVerification?: () => boolean) {
  const module = useWhispersStore()
  const user = useUserStore()
  const publishingPolicy = useContentPublishingPolicyStore()
  const id = ref('')
  const record = ref<OwnerPost | null>(null)
  const title = ref('')
  const body = ref('')
  const topics = ref<string[]>([])
  const titleTopics = ref<string[]>([])
  const imageIds = ref<string[]>([])
  const imagesBusy = ref(false)
  const imagesPicking = ref(false)
  const mode = ref<IdentityInput['mode']>('anonymous')
  const tags = ref(whisperTagsDraft())
  const nickname = ref<NicknameState | null>(null)
  const identityNotice = ref('')
  const identityConfirmed = ref(false)
  const localDraft = useContentDraft(
    'whisper',
    () => (user.validated ? user.user?.id || '' : ''),
    () => ({ ...draftFields(), identityConfirmed: false }),
  )
  let newDraftOpen = false
  function clear() {
    localDraft.pause()
    newDraftOpen = false
    record.value = null
    title.value = ''
    body.value = ''
    topics.value = []
    titleTopics.value = []
    imageIds.value = []
    imagesBusy.value = false
    imagesPicking.value = false
    mode.value = 'anonymous'
    tags.value = whisperTagsDraft()
    nickname.value = null
    identityNotice.value = ''
    identityConfirmed.value = false
  }
  const page = useWhisperPage(clear, undefined, {
    choosingImage: () => imagesPicking.value,
    openingVerification,
    onVerificationRequired: async () => {
      await Promise.all([publishingPolicy.refresh(), module.refresh()])
    },
  })
  const { busy, writing, error, notice, retryReady } = page
  const locked = computed(() => busy.value || writing.value || retryReady.value)
  const needsVerification = computed(
    () =>
      !!module.config?.enabled &&
      !!module.workspace &&
      !module.workspace.write_restricted &&
      (!id.value ||
        (record.value &&
          !['privacy_hold', 'isolated', 'restricted'].includes(record.value.status))) &&
      module.workspace.verification !== 'verified' &&
      publishingPolicy.requiresVerification('whisper'),
  )
  const canSave = computed(
    () =>
      !!module.config?.enabled &&
      !needsVerification.value &&
      (id.value
        ? canWhisperAction('OwnerPost', record.value, 'whisperPostUpdate')
        : canWhisperAction('Workspace', module.workspace, 'whisperPostCreate')),
  )
  const identityChanged = computed(() => {
    const saved = record.value?.identity_input
    if (!saved || saved.mode !== mode.value) return true
    if (saved.mode !== 'semi') return false
    const original = whisperTagsDraft(saved)
    return Object.keys(original).some((key) => {
      const field = key as keyof typeof original
      return original[field] !== tags.value[field]
    })
  })
  const identityNeedsConfirmation = computed(() => {
    const saved = record.value?.identity_input
    if (!saved || identityChanged.value || identityConfirmed.value) return false
    if (saved.mode === 'named')
      return saved.nickname_version !== nickname.value?.active?.nickname_version
    if (saved.mode === 'semi')
      return saved.dictionary_version !== module.config?.grade_dictionary.version
    return false
  })
  function savedFields(result: OwnerPost) {
    if (result.body === null) return editableArticle('', '', [], [])
    return editableArticle(result.title ?? '', result.body, result.topics, result.title_topics)
  }
  const saved = computed(() => (record.value ? savedFields(record.value) : null))
  const changed = computed(
    () =>
      !record.value ||
      saved.value?.title !== title.value ||
      saved.value.body !== body.value ||
      JSON.stringify(saved.value.topics) !== JSON.stringify(topics.value) ||
      JSON.stringify(saved.value.title_topics) !== JSON.stringify(titleTopics.value) ||
      JSON.stringify(record.value.images?.map((image) => image.id) ?? []) !==
        JSON.stringify(imageIds.value) ||
      identityChanged.value ||
      identityConfirmed.value,
  )
  function allowed(action: string) {
    if (action === 'whisperPostSubmit' && needsVerification.value) return false
    return !!module.config?.enabled && canWhisperAction('OwnerPost', record.value, action)
  }
  function applyRecord(result: OwnerPost) {
    if (id.value && result.id !== id.value) throw new Error('返回的帖子目标不匹配。')
    localDraft.pause()
    id.value = result.id
    record.value = result
    const article = savedFields(result)
    title.value = article.title
    body.value = article.body
    topics.value = article.topics
    titleTopics.value = article.title_topics
    imageIds.value = result.images?.map((image) => image.id) ?? []
    const identity = result.identity_input
    mode.value = identity?.mode ?? 'anonymous'
    tags.value = whisperTagsDraft(identity)
    identityConfirmed.value = false
  }
  function accept(result: OwnerPost) {
    applyRecord(result)
    if (canSave.value) openLocalDraft(result.version)
    notice.value = whisperStates[result.status]
  }
  function acceptSaved(result: OwnerPost) {
    localDraft.finish()
    accept(result)
  }
  function confirmIdentity() {
    if (locked.value || !canSave.value || !identityNeedsConfirmation.value) return
    try {
      identityFor(mode.value, tags.value, module.config, nickname.value)
      identityConfirmed.value = true
      error.value = ''
    } catch (failure) {
      error.value = failure instanceof Error ? failure.message : '请重新选择身份。'
    }
  }
  function draftFields() {
    return {
      title: title.value,
      body: body.value,
      topics: [...topics.value],
      titleTopics: [...titleTopics.value],
      imageIds: [...imageIds.value],
      mode: mode.value,
      tags: { ...tags.value },
      identityConfirmed: identityConfirmed.value,
    }
  }
  function restoreDraft(draft: ReturnType<typeof draftFields>) {
    title.value = draft.title
    body.value = draft.body
    topics.value = draft.topics
    titleTopics.value = draft.titleTopics
    imageIds.value = draft.imageIds
    mode.value = draft.mode
    tags.value = draft.tags
    identityConfirmed.value = draft.identityConfirmed
  }
  function openLocalDraft(version?: number, unsaved?: ReturnType<typeof draftFields>) {
    return localDraft.open(
      id.value,
      version,
      (draft) => restoreDraft({ ...draft, identityConfirmed: false }),
      unsaved,
    )
  }
  async function load(preserveDraft = false) {
    if (!session.getToken()) return
    const draft =
      preserveDraft && changed.value ? { ...draftFields(), version: record.value?.version } : null
    await page.read(async (active) => {
      await Promise.all([publishingPolicy.refresh(), module.refresh()])
      if (!active()) return
      if (!module.config?.enabled) throw new Error('悄悄话尚未开放或当前不可用。')
      try {
        const result = await callWhisper('whisperNicknameGet', {})
        if (active()) nickname.value = result
      } catch {
        if (active()) identityNotice.value = '昵称资料暂不可读取，仍可选择可用的匿名方式。'
      }
      if (!active()) return
      if (id.value) {
        const result = await callWhisper('whisperOwnPostGet', { path: { post_id: id.value } })
        if (active()) {
          applyRecord(result)
          if (result.body !== null && (canSave.value || needsVerification.value)) {
            openLocalDraft(result.version, draft ?? undefined)
            // 本机储存不可用时仍保留本次刷新前的内存输入。
            if (draft) restoreDraft({ ...draft, identityConfirmed: false })
          }
          if (
            draft &&
            result.body !== null &&
            (canWhisperAction('OwnerPost', result, 'whisperPostUpdate') || needsVerification.value)
          ) {
            if (draft.version !== undefined && draft.version !== result.version) {
              record.value = { ...result, version: draft.version }
              notice.value = '帖子已有更新，已保留你的输入。保存时将核对原版本。'
            }
          }
        }
      } else if (!newDraftOpen && (canSave.value || needsVerification.value)) {
        newDraftOpen = openLocalDraft()
      }
    })
  }
  async function save() {
    if (!canSave.value || locked.value || imagesBusy.value || !changed.value) return
    try {
      if (identityNeedsConfirmation.value) throw new Error('请确认当前身份或重新选择。')
      const data = {
        title: whisperText(title.value, 1, 40),
        body: whisperText(body.value),
        topics: [...topics.value],
        title_topics: [...titleTopics.value],
        ...(module.config?.media_enabled ? { image_ids: [...imageIds.value] } : {}),
        identity: identityFor(mode.value, tags.value, module.config, nickname.value),
      }
      if (record.value) {
        const target = record.value.id
        const epoch = session.getEpoch()
        const draft = draftFields()
        await page.write(
          'whisperPostUpdate',
          {
            path: { post_id: record.value.id },
            data: { ...data, expected_version: record.value.version },
            key: whisperKey(),
          },
          acceptSaved,
          async () => {
            await load()
            if (
              session.getEpoch() === epoch &&
              !error.value &&
              record.value?.id === target &&
              record.value.body !== null &&
              canSave.value
            ) {
              // 版本冲突后先读取权威状态，仍有权限时保留输入，由本人再次确认保存。
              restoreDraft({ ...draft, identityConfirmed: false })
            }
          },
        )
      } else await page.write('whisperPostCreate', { data, key: whisperKey() }, acceptSaved, load)
    } catch (failure) {
      error.value = failure instanceof Error ? failure.message : '请核对输入。'
    }
  }
  function signatureValid() {
    if (mode.value !== 'anonymous' || module.anonymousName) return true
    error.value = '请先读取固定匿名署名，或改选其他身份。'
    return false
  }
  async function submit() {
    if (!record.value || !allowed('whisperPostSubmit') || locked.value || imagesBusy.value) return
    if (changed.value) {
      error.value = '请先保存当前修改，再单独提交审核。'
      return
    }
    if (!signatureValid()) return
    await page.write(
      'whisperPostSubmit',
      {
        path: { post_id: record.value.id },
        data: { expected_version: record.value.version },
        key: whisperKey(),
      },
      acceptSaved,
      load,
    )
  }
  async function submitDraft() {
    if (!signatureValid()) return
    if (mode.value === 'anonymous') {
      const epoch = session.getEpoch()
      const name = module.anonymousName
      const { confirm } = await uni.showModal({
        title: '确认公开署名',
        content: '将使用固定署名「' + name + '」，不展示个人头像。别人可能在不同帖子中认出你。',
        confirmText: '继续送审',
      })
      if (
        !confirm ||
        epoch !== session.getEpoch() ||
        name !== module.anonymousName ||
        mode.value !== 'anonymous'
      )
        return
    }
    if (locked.value || imagesBusy.value) return
    if (changed.value && canSave.value) {
      await save()
      if (error.value || retryReady.value || changed.value) return
    }
    await submit()
  }
  async function withdraw() {
    if (!record.value || !allowed('whisperPostWithdraw') || locked.value) return
    await page.write(
      'whisperPostWithdraw',
      {
        path: { post_id: record.value.id },
        data: { expected_version: record.value.version },
        key: whisperKey(),
      },
      accept,
      load,
    )
  }
  async function commentsSetting() {
    if (!record.value || !allowed('whisperCommentsSetting') || locked.value) return
    await page.write(
      'whisperCommentsSetting',
      {
        path: { post_id: record.value.id },
        data: {
          expected_version: record.value.version,
          comments_open: !record.value.comments_open,
        },
        key: whisperKey(),
      },
      accept,
      load,
    )
  }

  return {
    module,
    id,
    record,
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
    page,
    busy,
    writing,
    error,
    notice,
    retryReady,
    locked,
    canSave,
    needsVerification,
    identityNeedsConfirmation,
    confirmIdentity,
    changed,
    allowed,
    load,
    save,
    submit,
    withdraw,
    commentsSetting,
    submitDraft,
    draftMessage: localDraft.message,
  }
}

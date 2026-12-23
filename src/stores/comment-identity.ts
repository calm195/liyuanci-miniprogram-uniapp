import { ref, watch, computed } from 'vue'
import { defineStore } from 'pinia'
import { session } from '@/utils/session'
import {
  commentCapabilities,
  commentIdentities,
  type Candidates,
  type Capabilities,
  type Domain,
} from '@/api/comments'
import { useUserStore } from '@/stores/user'
import { config } from '@/config'
import {
  readCommentIdentityPreference,
  saveCommentIdentityPreference,
} from '@/utils/whisper-comment-preference'
import { publicTagName, whisperTagsDraft } from '@/utils/whisper-content'
import type { IdentityInput } from '@/types/whispers'

export const useCommentIdentity = defineStore('comment-identity', () => {
  const user = useUserStore()
  const candidates = ref<Candidates | null>(null)
  const caps = ref<Capabilities | null>(null)
  const preference = ref<IdentityInput>({ mode: 'anonymous' })
  const warning = ref('')
  const loading = ref(false)
  let run = 0
  let refreshing: Promise<void> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let acknowledged = false
  watch(
    [() => session.getEpoch(), () => user.user?.id],
    () => {
      run++
      candidates.value = null
      caps.value = null
      preference.value = { mode: 'anonymous' }
      warning.value = ''
      acknowledged = false
      loading.value = false
      refreshing = undefined
      clearTimeout(retry)
    },
    { flush: 'sync' },
  )
  const module = computed(() =>
    candidates.value
      ? {
          enabled: true,
          grade_dictionary: candidates.value.grade_dictionary,
          semi_available: candidates.value.semi?.state === 'ready',
        }
      : null,
  )
  const nickname = computed(() => ({ active: candidates.value?.named?.active ?? null }))
  function issue(id: IdentityInput) {
    const c = candidates.value
    if (!c) return '正在确认评论身份'
    if (id.mode === 'anonymous')
      return c.anonymous?.state === 'ready' && c.anonymous.label ? '' : '匿名署名暂不可用，正在恢复'
    if (id.mode === 'named')
      return c.named?.state === 'ready' &&
        nickname.value.active?.nickname_version === id.nickname_version
        ? ''
        : '昵称已变化，请重新确认'
    if (!module.value?.semi_available || id.dictionary_version !== c.grade_dictionary.version)
      return '标签已变化，请重新确认'
    if (
      !Object.keys(id.tags).length ||
      Object.entries(id.tags).some(([k, v]) => v !== c.profile_tags?.[k as keyof typeof id.tags])
    )
      return '资料已变化，请重新确认'
    if (id.tags.gender === 'undisclosed') return '请选择可公开的标签'
    return ''
  }
  function label(id: IdentityInput) {
    const c = candidates.value
    if (!c || issue(id)) return ''
    if (id.mode === 'anonymous') return c.anonymous?.label || ''
    if (id.mode === 'named') return c.named.active?.label || ''
    if (c.hide_identity_tags) return '小鲤鱼'
    return c.profile_nickname?.trim() || publicTagName(id.tags, module.value)
  }
  function choose(id: IdentityInput) {
    const reason = issue(id)
    if (reason) throw new Error(reason)
    const next = saveCommentIdentityPreference(
      user.user?.id,
      id.mode,
      whisperTagsDraft(id),
      module.value,
      nickname.value,
    )
    preference.value = next
    warning.value = ''
    return next
  }
  function refresh() {
    if (!session.getToken() || !user.user?.id) return Promise.resolve()
    if (refreshing) return refreshing
    const ticket = ++run
    loading.value = true
    clearTimeout(retry)
    refreshing = (async () => {
      try {
        const flags = await commentCapabilities().catch((e) => {
          if (run === ticket) caps.value = null
          throw e
        })
        if (run !== ticket) return
        if (
          !['wish', 'whisper', 'guide'].every((k) => {
            const cap = flags?.[k as Domain]
            return (
              cap &&
              [0, 1].includes(cap.write) &&
              [0, 1].includes(cap.read) &&
              [0, 1].includes(cap.reconcile) &&
              Number.isSafeInteger(cap.min_write) &&
              cap.min_write >= 0
            )
          })
        ) {
          caps.value = null
          throw new Error()
        }
        caps.value = flags
        if (!flags.wish.write && !flags.whisper.write) {
          candidates.value = null
          return
        }
        const c = await commentIdentities()
        if (run !== ticket) return
        if (
          !Number.isSafeInteger(c.profile_version) ||
          c.profile_version < 1 ||
          !Array.isArray(c.grade_dictionary?.items)
        )
          throw new Error()
        candidates.value = c
        const saved = readCommentIdentityPreference(user.user?.id, module.value, nickname.value)
        preference.value = saved.identity
        warning.value = saved.notice || issue(saved.identity)
      } catch {
        if (run !== ticket) return
        candidates.value = null
        warning.value = '评论身份暂不可用，正在恢复'
      } finally {
        if (run === ticket) {
          loading.value = false
          refreshing = undefined
          if (
            (!candidates.value || issue({ mode: 'anonymous' })) &&
            (!caps.value || caps.value.wish.write || caps.value.whisper.write)
          )
            retry = setTimeout(() => void refresh(), 12000)
        }
      }
    })()
    return refreshing
  }
  function upgrade(domain: Domain) {
    return (caps.value?.[domain]?.min_write ?? 0) > 1
  }
  async function confirmEdit(
    record: { compared_profile_version?: number; profile_nickname_changed?: boolean },
    preview?: number,
  ) {
    if (
      !preview ||
      record.compared_profile_version !== preview ||
      typeof record.profile_nickname_changed !== 'boolean'
    )
      throw new Error('资料已变化，请核对本人记录。')
    if (!record.profile_nickname_changed) return
    const c = candidates.value
    if (!c || c.profile_version !== preview) throw new Error('请核对本人记录。')
    const label = c.profile_nickname || ''
    const decision = await uni.showModal({
      title: '请确认本次送审署名',
      content:
        (label ? '本次送审昵称为“' + label + '”。' : '昵称已清空，本次将使用标签称呼。') +
        (c.hide_identity_tags ? '公开时仅展示头像和“小鲤鱼”。' : ''),
      confirmText: '确认送审',
      cancelText: '继续编辑',
    })
    if (!decision.confirm || candidates.value?.profile_version !== preview)
      throw new Error('已保留草稿，请核对署名。')
  }
  async function ready(
    domain: Domain,
    preview?: number,
    requiresIdentity = true,
    scene: 'comment' | 'task' | 'taskReply' = 'comment',
  ) {
    const ticket = session.getEpoch()
    await refresh()
    const cap = caps.value?.[domain]
    if (ticket !== session.getEpoch() || !cap) throw new Error('暂时无法确认评论能力，请稍后再试。')
    if (upgrade(domain)) throw new Error('请更新小程序后再发言。')
    if (!cap.write) {
      if (preview !== undefined) throw new Error('评论功能已变化，请核对后再试。')
      return false
    }
    if (!cap.reconcile || !cap.read) throw new Error('暂时无法确认发送结果，请稍后重试。')
    if (
      requiresIdentity &&
      domain !== 'guide' &&
      (!candidates.value || preview !== candidates.value.profile_version)
    )
      throw new Error('资料已变化，请核对当前署名后再提交。')
    if (scene === 'taskReply') {
      const answer = await uni.showModal({
        title: '确认回复署名',
        content:
          '仅展示公开称呼，不展示个人头像。使用固定匿名署名时，其他读者可能会在不同帖子中认出你。',
        confirmText: '继续回复',
      })
      if (!answer.confirm || ticket !== session.getEpoch()) throw new Error('已保留草稿')
    }
    if (domain !== 'guide' && scene === 'comment' && !acknowledged) {
      const key = 'comment-avatar-disclosure:' + config.apiBaseUrl + ':' + user.user?.id
      try {
        acknowledged = uni.getStorageSync(key) === 1
      } catch {
        /* 存储不可用时仅保留本次会话。 */
      }
      if (!acknowledged) {
        const ok = await new Promise<boolean>((resolve) =>
          uni.showModal({
            title: '发言前，请确认显示方式',
            content:
              '三种身份都会展示个人头像。完全匿名使用固定署名，其他人可能在心愿和悄悄话里认出你。帖主发言还会标出“帖主”。',
            confirmText: '我知道了',
            cancelText: '暂不发言',
            success: (r) => resolve(r.confirm),
            fail: () => resolve(false),
          }),
        )
        if (!ok || ticket !== session.getEpoch()) throw new Error('已保留草稿')
        acknowledged = true
        try {
          uni.setStorageSync(key, 1)
        } catch {
          /* 不影响本次发送。 */
        }
      }
    }
    return true
  }
  return {
    candidates,
    caps,
    preference,
    warning,
    loading,
    issue,
    label,
    choose,
    refresh,
    ready,
    upgrade,
    confirmEdit,
  }
})

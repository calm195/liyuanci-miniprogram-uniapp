import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as auth from '@/api/auth'
import { config } from '@/config'
import type { UserInfo, Verification, VerificationState } from '@/types/api'
import { session } from '@/utils/session'
import { verificationLabel } from '@/utils/access'
export const useUserStore = defineStore('user', () => {
  const user = ref<UserInfo | null>(null)
  const verification = ref<Verification | null>(null)
  const busy = ref(false)
  const validated = ref(false)
  const expired = ref(false)
  let generation = 0
  let refreshGeneration = 0
  let pendingLogin: { cancelled: boolean; sessionEpoch?: number } | null = null
  const isLoggedIn = computed(() => !!user.value)
  const label = computed(() => verificationLabel(user.value))
  function clear() {
    generation++
    session.clear()
    user.value = null
    verification.value = null
    validated.value = false
  }
  async function refresh(includeVerification = true, silent = false) {
    if (!session.getToken() || config.useMock) return
    const current = generation
    const request = ++refreshGeneration
    const epoch = session.getEpoch()
    const active = () =>
      current === generation && request === refreshGeneration && epoch === session.getEpoch()
    if (!silent) validated.value = false
    if (!silent || includeVerification) verification.value = null
    try {
      const me = await auth.getMe(silent)
      // 页面显示和应用恢复可能并发刷新，只接受最新一轮资格与审核资料。
      if (!active()) return
      user.value = me
      validated.value = true
    } catch (failure) {
      if (!active()) return
      validated.value = false
      throw failure
    }
    // 审核详情仅用于展示。读取失败时保留已复核的普通会话，401 仍由请求层统一清除。
    const status = user.value.verification
    if (includeVerification && (status === 'pending' || status === 'rejected')) {
      try {
        const result = await auth.getVerification(silent)
        if (active()) verification.value = result
      } catch (failure) {
        if (active()) throw failure
      }
    }
  }

  function acceptAvatarProfile(me: UserInfo, epoch: number) {
    const current = user.value
    if (!validated.value || epoch !== session.getEpoch() || !current || current.id !== me.id)
      return null
    if (me.version < current.version) return current
    // 写入回执比并发的旧资料读取更新，防止旧头像在个人中心重新出现。
    refreshGeneration++
    user.value = me
    return me
  }

  async function login(includeVerification = true) {
    if (busy.value) return
    busy.value = true
    const current = generation
    const attempt: NonNullable<typeof pendingLogin> = { cancelled: false }
    pendingLogin = attempt
    const active = () => !attempt.cancelled && current === generation
    try {
      const code = await auth.wechatCode()
      if (!active()) return
      // 每次重新登录成对获取凭据；同次网络重发必须复用这两个值，不单独更换请求标识。
      const clientRequestId = `wx-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const result = await auth.login(code, clientRequestId)
      if (!active()) return
      session.setToken(result.token)
      attempt.sessionEpoch = session.getEpoch()
      user.value = result.me
      expired.value = false
      await refresh(includeVerification)
    } finally {
      pendingLogin = null
      busy.value = false
    }
  }
  function cancelPendingLogin() {
    if (!pendingLogin) return
    pendingLogin.cancelled = true
    // 用户取消时，撤销这次尚未完成资格复核的本机会话，并隔离迟到回执。
    if (pendingLogin.sessionEpoch === session.getEpoch()) clear()
  }
  async function logout() {
    if (busy.value) return
    busy.value = true
    try {
      if (session.getToken() && !config.useMock) await auth.revokeSession(`logout-${Date.now()}`)
    } finally {
      clear()
      busy.value = false
    }
  }
  function simulate(state: VerificationState) {
    if (!config.useMock) return
    clear()
    user.value = { id: 'synthetic-user', version: 1, verification: state, allowed_actions: [] }
    verification.value =
      state === 'rejected'
        ? {
            request_id: 'synthetic-request',
            version: 1,
            status: 'rejected',
            reason: '合成原因：资料无法确认',
            revision_suggestion: '合成建议：重新提交清晰资料',
          }
        : null
    validated.value = true
  }
  uni.$on('auth:expired', () => {
    clear()
    expired.value = true
  })
  return {
    user,
    verification,
    busy,
    validated,
    expired,
    isLoggedIn,
    label,
    login,
    cancelPendingLogin,
    logout,
    refresh,
    acceptAvatarProfile,
    simulate,
    clearSession: clear,
  }
})

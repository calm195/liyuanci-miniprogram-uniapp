import { pageTicket } from '@/utils/page-scope'
import { computed, ref, watch } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import { config } from '@/config'
import { session } from '@/utils/session'
import { RequestError } from '@/utils/request'
import { ResourceEntryUnavailable } from '@/api/resources'
import { useUserStore } from '@/stores/user'
import { resourceGate } from '@/utils/resources'
export function resourceFailure(failure: unknown): string {
  if (failure instanceof ResourceEntryUnavailable) return failure.message
  if (!(failure instanceof RequestError))
    return failure instanceof Error ? failure.message : '操作未完成，请重试。'
  if (failure.statusCode === 401) return '登录已过期，请重新登录。'
  if (failure.error_code === 'VERIFICATION_REQUIRED') return '请先完成有效学生认证。'
  if (failure.statusCode === 403)
    return '账号当前受限，暂时无法访问或操作资料，可前往警告与申诉查看。'
  if (failure.statusCode === 404) return '资料已下架或当前不可访问。'
  if (failure.statusCode === 409) return '资料或反馈已变化，请核对刷新后的内容再操作。'
  if (failure.statusCode === 429) return '操作较频繁，请稍后重试。'
  if (failure.statusCode === 400 || failure.statusCode === 413 || failure.statusCode === 415)
    return '请求参数不符合要求，请重新操作。'
  if (failure.code === -2 || failure.code === -3) return '接口资料不符合约定，已停止本次操作。'
  return '请求未完成，请检查网络后重试。'
}
export function useResourcePage(clear: () => void, forget?: () => void) {
  const user = useUserStore()
  const ready = ref(false)
  const busy = ref(false)
  const error = ref('')
  // 资格刷新可能同步撤销当前加载。提示随最新身份计算，同一轮请求退出后仍可引导用户办理认证。
  const accessMessage = computed(() => {
    session.getEpoch()
    return resourceGate(user.user, user.validated, session.getToken(), config.useMock)
  })
  const gate = computed(() => (busy.value || error.value ? '' : accessMessage.value))
  const notice = ref('')
  let visible = false
  let generation = 0
  const ticket = () =>
    pageTicket(
      () => visible,
      () => generation,
      () => session.getEpoch(),
      () => user.user?.id,
    )
  function reset() {
    generation++
    ready.value = false
    busy.value = false
    error.value = ''
    notice.value = ''
    clear()
  }
  async function enter(load: (active: () => boolean) => Promise<void>, replace = false) {
    if (!visible) return
    if (busy.value && !replace) return
    if (!ready.value) reset()
    else {
      generation++
      error.value = ''
      notice.value = ''
    }
    const g = generation,
      epoch = session.getEpoch()
    // 首次刷新可将 user 从 null 更新为当前主体，刷新期间只绑定会话与页面。
    const current = () => visible && g === generation && epoch === session.getEpoch()
    busy.value = true
    try {
      if (session.getToken() && !config.useMock) await user.refresh(false, true)
      if (!current()) return
      if (accessMessage.value) {
        forget?.()
        clear()
        ready.value = false
        return
      }
      await load(ticket())
      if (current()) ready.value = true
    } catch (failure) {
      if (current()) {
        if (failure instanceof RequestError && [401, 403].includes(failure.statusCode)) forget?.()
        clear()
        ready.value = false
        error.value = resourceFailure(failure)
      }
    } finally {
      if (current()) busy.value = false
    }
  }
  function fail(failure: unknown) {
    error.value = resourceFailure(failure)
    if (failure instanceof RequestError && [401, 403, 404].includes(failure.statusCode)) {
      generation++
      if (failure.statusCode !== 404) forget?.()
      clear()
      ready.value = false
      busy.value = false
    }
  }
  onShow(() => {
    visible = true
    reset()
  })
  const leave = () => {
    visible = false
    reset()
  }
  onHide(leave)
  onUnload(leave)
  const forgetSession = () => {
    forget?.()
    reset()
  }
  watch(() => session.getEpoch(), forgetSession, { flush: 'sync' })
  watch(
    () => user.user?.id,
    (next, old) => {
      if (old && next !== old) forgetSession()
    },
    { flush: 'sync' },
  )
  watch(
    () => user.user?.verification,
    (next, old) => {
      if (old === 'verified' && next !== old) forgetSession()
    },
    { flush: 'sync' },
  )
  return { user, ready, busy, error, gate, notice, ticket, enter, fail }
}

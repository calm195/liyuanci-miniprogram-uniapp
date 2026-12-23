<script setup lang="ts">
import { refreshShareConfig, restoreBrand, pauseShareRefresh } from '@/api/share'
import { watch } from 'vue'
import { useCommentIdentity } from '@/stores/comment-identity'
import { refreshDictionaries } from '@/features/dictionaries/load'
import { onAppShow, onAppHide, onThemeChange } from '@dcloudio/uni-app'
import { useUserStore } from '@/stores/user'
import { config } from '@/config'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import { useEntryStore } from '@/stores/entry'
import { useDeletionStore } from '@/stores/deletion'
import { useThemeStore } from '@/stores/theme'
import { useUnreadStore } from '@/stores/unread'
import { isShareBrowseOnly } from '@/utils/shared-content-navigation'
import type { SharePageVisit } from '@/utils/weixin-page-share'
restoreBrand()
const theme = useThemeStore()
const unread = useUnreadStore()
let foreground: 'background' | 'waiting' | 'preview' | 'normal' = 'background'
let validationRun = 0
let validationTimer: ReturnType<typeof globalThis.setTimeout> | undefined
function stopValidation() {
  validationRun++
  globalThis.clearTimeout(validationTimer)
}
onAppHide(() => {
  pauseShareRefresh()
  stopValidation()
  foreground = 'background'
  unread.stop()
})
onThemeChange(({ theme: systemMode }) => theme.updateSystemMode(systemMode))
function refreshPublicDictionaries() {
  if (!config.useMock)
    void refreshDictionaries().catch(() => {
      /* 保留已验证快照，首次失败显示安全占位。 */
    })
}
const deletion = useDeletionStore()
// 确认注销后同时暂停已有轮询与新轮询，前台且命令已结束才恢复。
watch(
  () => deletion.submitting || deletion.uncertain,
  (paused) => {
    if (paused) {
      stopValidation()
      unread.stop()
    } else if (foreground === 'normal') unread.start()
  },
  { flush: 'sync' },
)
function resumeSession() {
  if (deletion.submitting || deletion.uncertain) return
  unread.start()
  stopValidation()
  const user = useUserStore()
  const run = validationRun
  const epoch = session.getEpoch()
  const active = () =>
    run === validationRun &&
    foreground === 'normal' &&
    epoch === session.getEpoch() &&
    !deletion.submitting &&
    !deletion.uncertain
  // 启动时服务短暂不可用，只复核原会话，不触发登录或重放之前的业务操作。
  async function validate(attempt: number) {
    if (!active() || (attempt > 0 && (!session.getToken() || user.validated || user.busy))) return
    try {
      await user.refresh(false, true)
    } catch (error) {
      if (!active() || !session.getToken() || !(error instanceof RequestError)) return
      const delay = [2000, 5000, 15000][attempt]
      if (
        !delay ||
        (error.retryAfter ?? 0) > 2147483 ||
        !(
          error.statusCode >= 500 ||
          ['REQUEST_TIMEOUT', 'REQUEST_TRANSPORT_FAILED'].includes(error.error_code)
        )
      )
        return
      validationTimer = globalThis.setTimeout(
        () => void validate(attempt + 1),
        Math.max(delay, (error.retryAfter ?? 0) * 1000),
      )
      return
    }
    if (active() && user.validated)
      await useCommentIdentity()
        .refresh()
        .catch(() => {})
  }
  void validate(0)
}
onAppShow(() => {
  theme.updateSystemMode()
  // 微信热启动的入口参数不一定对应当前页面，等实际显示的页面通知后再恢复会话。
  foreground = 'waiting'
  // #ifndef MP-WEIXIN
  foreground = 'normal'
  void refreshShareConfig()
  refreshPublicDictionaries()
  resumeSession()
  // #endif
})
// #ifdef MP-WEIXIN
uni.$on('app:share-page-visible', ({ brandPreview, shareHome, firstShow }: SharePageVisit) => {
  if (foreground === 'background') return
  if (brandPreview || isShareBrowseOnly()) {
    pauseShareRefresh()
    if (foreground !== 'preview') {
      stopValidation()
      unread.stop()
      if (!brandPreview) refreshPublicDictionaries()
    }
    foreground = 'preview'
    return
  }
  // 仅新进好友首页时关闭前一页面遗留的提示。后台恢复时保留访客主动选择的登录状态。
  if (firstShow && shareHome && !config.useMock && !session.getToken())
    useEntryStore().cancelLogin()
  if (foreground === 'normal') return
  foreground = 'normal'
  void refreshShareConfig()
  refreshPublicDictionaries()
  resumeSession()
})
// #endif
</script>
<style>
@import './styles/tailwind.css';
/* #ifdef H5 */
/* H5 的原生栏不支持 custom，保留应用自己的导航与未读角标。 */
uni-tabbar {
  display: none !important;
}
/* #endif */
</style>
<style lang="scss">
@use './styles/index.scss';
</style>

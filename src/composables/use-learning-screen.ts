import { computed, nextTick } from 'vue'
import { onPageScroll, onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useLoginRefresh } from '@/composables/use-login'
import { useResourcePage } from '@/composables/use-resource-page'

// 页面隐藏时清除私有内容；同一会话返回时用原筛选重新取数，再恢复滚动位置。
export function useLearningScreen(
  read: (active: () => boolean) => Promise<void>,
  clear: () => void,
  forget: () => void,
) {
  let scrollTop = 0
  let navigation = 0
  const page = useResourcePage(clear, () => {
    scrollTop = 0
    forget()
  })
  onPageScroll((event) => {
    if (page.ready.value) scrollTop = event.scrollTop
  })
  async function reload(resetScroll = false) {
    if (resetScroll) scrollTop = 0
    const generation = ++navigation
    const position = scrollTop
    await page.enter(read, true)
    if (generation !== navigation || !page.ready.value || page.busy.value) return
    const active = page.ticket()
    await nextTick()
    if (active() && generation === navigation)
      uni.pageScrollTo({ scrollTop: position, duration: 0 })
  }
  onShow(() => void reload())
  onPullDownRefresh(async () => {
    try {
      await reload(true)
    } finally {
      uni.stopPullDownRefresh()
    }
  })
  useLoginRefresh(() => reload())
  const canApply = computed(
    () =>
      page.user.validated &&
      page.user.user?.verification === 'verified' &&
      page.user.user.allowed_actions.includes('postLearningApplications'),
  )
  return { ...page, reload, canApply }
}

import { computed, nextTick } from 'vue'
import { onPageScroll, onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { useLoginRefresh } from '@/composables/use-login'
import { useResourcePage } from '@/composables/use-resource-page'

// 页面隐藏时清除私有内容；同一会话返回时用原筛选重新取数，再恢复滚动位置。
export function useLearningScreen(
  read: (active: () => boolean) => Promise<void>,
  clear: () => void,
  forget: () => void,
  afterRead?: () => Promise<void>,
  focus?: () => string,
) {
  let scrollTop = 0
  let returnPosition: number | undefined
  let navigation = 0
  const page = useResourcePage(clear, () => {
    scrollTop = 0
    returnPosition = undefined
    forget()
  })
  onPageScroll((event) => {
    if (page.ready.value) scrollTop = event.scrollTop
  })
  async function rememberScroll() {
    const active = page.ticket()
    const position = await new Promise<number>((resolve) => {
      uni
        .createSelectorQuery()
        .selectViewport()
        .scrollOffset((viewport) => {
          const offset = Array.isArray(viewport) ? viewport[0] : viewport
          resolve(offset?.scrollTop ?? scrollTop)
        })
        .exec()
    })
    if (active()) returnPosition = position
  }
  async function reload(resetScroll = false) {
    if (resetScroll) {
      scrollTop = 0
      returnPosition = undefined
    }
    const generation = ++navigation
    const position = returnPosition ?? scrollTop
    await page.enter(read, true)
    if (generation !== navigation || !page.ready.value || page.busy.value) return
    const active = page.ticket()
    if (afterRead) await afterRead()
    await nextTick()
    if (afterRead && position > 0 && active()) {
      // 小程序子组件跨视图层更新，等原生视口完成查询后再恢复位置。
      await new Promise<void>((resolve) => {
        uni
          .createSelectorQuery()
          .selectViewport()
          .scrollOffset(() => resolve())
          .exec()
      })
    }
    if (active() && generation === navigation) {
      returnPosition = undefined
      const selector = focus?.()
      if (selector) uni.pageScrollTo({ selector, duration: 0 })
      else uni.pageScrollTo({ scrollTop: position, duration: 0 })
    }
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
  return { ...page, reload, canApply, rememberScroll }
}

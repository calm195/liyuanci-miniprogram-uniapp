import { mainNavigation, openMainPage } from './navigation.ts'
import { nativeShareQuery, sharePage } from './share.ts'
import type { ShareKind } from '../types/story.ts'

declare const wx: { getApiCategory?: () => string }

const home = mainNavigation[0].url
export type SharedContentKind = ShareKind | 'whisper' | 'guide'
let rebuilding: { detail: string; ready: Promise<boolean> } | undefined
let latest: { detail: string } | undefined

export function isShareBrowseOnly() {
  const nativeCategory = typeof wx === 'undefined' ? undefined : wx.getApiCategory?.()
  if (nativeCategory) return nativeCategory === 'browseOnly'
  const entry = uni.getEnterOptionsSync?.() as
    (ReturnType<typeof uni.getEnterOptionsSync> & { apiCategory?: string }) | undefined
  return entry?.apiCategory === 'browseOnly' || entry?.scene === 1154
}

export function sharedContentPath(kind: SharedContentKind, id: string, reference?: string) {
  const page =
    kind === 'whisper'
      ? '/pages/whispers/detail'
      : kind === 'guide'
        ? '/pages/guides/detail'
        : sharePage(kind)
  // 无效引用也保留分享来源，详情显示不可查看后仍能返回首页。
  const query =
    reference === undefined
      ? nativeShareQuery(id)
      : `ref=${encodeURIComponent(reference || 'invalid')}`
  return `${page}?${query}`
}

function currentPage() {
  const pages = getCurrentPages()
  return pages[pages.length - 1]
}

function reopenFromHome(target: { detail: string }) {
  const homepage = currentPage()
  if (latest !== target || homepage?.route !== home.slice(1)) return
  uni.navigateTo({
    url: target.detail,
    fail: () => {
      if (latest !== target || currentPage() !== homepage) return
      uni.showModal({
        title: '暂时无法打开分享内容',
        content: '可以重试打开刚才的分享。',
        confirmText: '重试',
        success: ({ confirm }) => {
          if (confirm && currentPage() === homepage) reopenFromHome(target)
        },
      })
    },
  })
}

export async function prepareSharedContentBackStack(detail: string) {
  if (isShareBrowseOnly()) return false
  const pages = getCurrentPages()
  if (pages[pages.length - 2]?.route === home.slice(1)) {
    rebuilding = undefined
    latest = undefined
    return false
  }
  if (rebuilding) {
    rebuilding.detail = detail
    return rebuilding.ready
  }
  let finish!: (handled: boolean) => void
  const ready = new Promise<boolean>((resolve) => {
    finish = resolve
  })
  const target = { detail, ready }
  rebuilding = latest = target
  // 微信侧滑直接弹出原生页面栈。等首页建栈完成后，再打开最新的分享目标。
  uni.reLaunch({
    url: home,
    success: () => {
      setTimeout(() => {
        if (rebuilding !== target) return
        rebuilding = undefined
        reopenFromHome(target)
      }, 0)
      finish(true)
    },
    fail: () => {
      if (rebuilding === target) {
        rebuilding = latest = undefined
        uni.$emit('app:notice', {
          message: '暂时无法准备返回首页，可使用下方导航。',
          kind: 'error',
        })
      }
      finish(false)
    },
  })
  return ready
}

export async function openSharedContentDestination(kind: SharedContentKind | 'home') {
  if (isShareBrowseOnly()) return
  try {
    if (kind === 'guide') {
      await uni.redirectTo({ url: '/pages/guides/index' })
    } else if (kind === 'story') {
      await uni.redirectTo({ url: sharePage('story') })
    } else {
      const tab = kind === 'wish' ? 'pond' : kind === 'whisper' ? 'whispers' : 'home'
      const destination = mainNavigation.find((item) => item.key === tab)!
      await openMainPage(destination.url)
    }
  } catch {
    uni.$emit('app:notice', { message: '页面跳转失败，请重试。', kind: 'error' })
  }
}

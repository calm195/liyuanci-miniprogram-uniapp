import { computed, nextTick, reactive } from 'vue'
import type { HashtagKind } from './hashtags'
import { hashtagUrl } from './hashtags'
import { session } from './session'

// 页面实例标识同一个返回栈位置，记录筛选页可见范围与滚动高度，无需缓存公开正文。
const origins = new WeakMap<
  object,
  { kind: HashtagKind; count: number; top: number; epoch: number; contentId?: string }
>()
const navigating = new WeakSet<object>()
const expandedCards = new WeakMap<object, { epoch: number; ids: Set<string> }>()
function currentPage() {
  if (typeof getCurrentPages !== 'function') return
  const pages = getCurrentPages()
  return pages[pages.length - 1]
}

// 广场离开时会销毁卡片。只按来源保存已展开的公开内容 ID，原生页面出栈后随之释放。
export function useHashtagCardExpansion(card: { origin: HashtagKind; contentId: string }) {
  const page = currentPage() ?? {}
  const ids = computed(() => {
    const epoch = session.getEpoch()
    let state = expandedCards.get(page)
    if (!state || state.epoch !== epoch) {
      state = { epoch, ids: reactive(new Set<string>()) }
      expandedCards.set(page, state)
    }
    return state.ids
  })
  const key = () => card.origin + ':' + card.contentId
  return computed({
    get: () => ids.value.has(key()),
    set(expanded: boolean) {
      if (expanded) ids.value.add(key())
      else ids.value.delete(key())
    },
  })
}
export async function openHashtag(name: string, kind?: HashtagKind, count = 0, contentId?: string) {
  const page = currentPage()
  if (!page || navigating.has(page)) return
  navigating.add(page)
  const epoch = session.getEpoch()
  try {
    if (kind) {
      const top = await new Promise<number>((resolve) => {
        uni
          .createSelectorQuery()
          .selectViewport()
          .scrollOffset((value) => {
            const offset = Array.isArray(value) ? value[0] : value
            resolve(offset?.scrollTop || 0)
          })
          .exec()
      })
      if (page !== currentPage() || epoch !== session.getEpoch()) return
      origins.set(page, { kind, count, top, epoch, contentId })
    }
    await new Promise<void>((resolve, reject) =>
      uni.navigateTo({ url: hashtagUrl(name), success: () => resolve(), fail: reject }),
    )
  } catch {
    origins.delete(page)
    if (page === currentPage())
      uni.$emit('app:notice', { message: '话题页暂时无法打开，请重试。', kind: 'error' })
  } finally {
    navigating.delete(page)
  }
}
export async function restoreHashtagOrigin(
  kind: HashtagKind,
  count: () => number,
  next: () => string | null,
  loadMore: () => Promise<void>,
) {
  const page = currentPage()
  const saved = page && origins.get(page)
  if (!page || !saved || saved.kind !== kind) return
  origins.delete(page)
  const current = () => currentPage() === page && saved.epoch === session.getEpoch()
  const seen = new Set<string>()
  while (current() && count() < saved.count) {
    const cursor = next()
    if (!cursor || seen.has(cursor)) break
    seen.add(cursor)
    await loadMore()
  }
  await nextTick()
  if (current()) uni.pageScrollTo({ scrollTop: saved.top, duration: 0 })
}

// 广场已经保留浏览轮次。返回只恢复位置，下一页继续留给换批或手动加载。
export async function restoreFeedHashtagOrigin(
  kind: 'wish' | 'whisper',
  before: string[],
  after: string[],
  active: () => boolean,
): Promise<boolean> {
  const page = currentPage()
  const saved = page && origins.get(page)
  if (!page || !saved || saved.kind !== kind) return false
  origins.delete(page)
  if (saved.epoch !== session.getEpoch()) return false
  const current = () => currentPage() === page && saved.epoch === session.getEpoch() && active()
  const index = saved.contentId ? before.indexOf(saved.contentId) : -1
  const remaining = new Set(after)
  const closest = (ids: string[]) => ids.find((id) => remaining.has(id))
  const preceding = index >= 0 ? before.slice(0, index) : []
  let anchor: string | undefined
  if (saved.contentId && index >= 0) {
    if (!remaining.has(saved.contentId))
      anchor = closest(before.slice(index + 1)) ?? closest(preceding.reverse())
    else if (preceding.some((id) => !remaining.has(id))) anchor = saved.contentId
  }
  await nextTick()
  if (!current()) return true
  const scroll = () => {
    if (current()) uni.pageScrollTo({ scrollTop: saved.top, duration: 0 })
  }
  if (anchor && /^[-_a-zA-Z0-9]+$/.test(anchor))
    uni.pageScrollTo({
      selector: `#${kind}-feed-${anchor}`,
      offsetTop: -12,
      duration: 0,
      fail: scroll,
    })
  else scroll()
  return true
}

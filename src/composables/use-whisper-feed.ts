import { restoreFeedHashtagOrigin } from '@/utils/hashtag-navigation'
import { nextTick, ref } from 'vue'
import { onHide, onPageScroll, onShow, onUnload } from '@dcloudio/uni-app'
import { callWhisper, listWhisperPosts } from '@/api/whispers'
import { useLoginRefresh } from '@/composables/use-login'
import { useWhisperHug } from '@/composables/use-whisper-hug'
import { useWhispersStore } from '@/stores/whispers'
import { useWhisperPage } from '@/composables/use-whisper-page'
import { mergeWhisperPage } from '@/utils/whisper-content'
import {
  emptyFeedRound,
  FeedCursorError,
  FeedRecheckError,
  feedCursor,
  recheckFeedRows,
  takeFeedBatch,
} from '@/utils/feed-round'
import { RequestError } from '@/utils/request'
import { session } from '@/utils/session'
import type { ContentSort } from '@/types/content'
import type { PublicPost } from '@/types/whispers'

export function useWhisperFeed(limit = 20) {
  const module = useWhispersStore()
  const items = ref<PublicPost[]>([])
  const cursor = ref<string | null>(null)
  const ready = ref(false)
  const cursorInvalid = ref(false)
  const recheckFailed = ref(false)
  const keyword = ref('')
  const sort = ref<ContentSort>('time')
  const seen = new Set<string>()
  const plaza = limit !== 1
  let round = emptyFeedRound<PublicPost>()
  let scrollTop = 0
  let entry = 0
  if (plaza)
    onPageScroll((event) => {
      scrollTop = event.scrollTop
    })
  function clear() {
    items.value = []
    cursor.value = null
    ready.value = false
    cursorInvalid.value = false
    recheckFailed.value = false
    seen.clear()
    round = emptyFeedRound()
    scrollTop = 0
  }
  const page = useWhisperPage(clear, () => void load(), { preservePublicList: plaza })
  function matches(item: PublicPost) {
    const query = keyword.value.trim().toLocaleLowerCase()
    return (
      !query || [item.title, item.body].some((value) => value?.toLocaleLowerCase().includes(query))
    )
  }
  async function recheck(item: PublicPost) {
    try {
      const current = await callWhisper('whisperPostGet', { path: { post_id: item.id } })
      return matches(current) ? current : undefined
    } catch (failure) {
      if (failure instanceof RequestError && [403, 404, 410].includes(failure.statusCode)) return
      throw failure
    }
  }
  async function advance(change: 'first' | 'append' | 'replace' | 'recheck') {
    await page.read(async (active) => {
      recheckFailed.value = false
      if (change === 'first' || change === 'recheck') await module.refresh(false)
      if (!active()) return
      if (!module.config?.enabled) {
        clear()
        throw new Error('悄悄话尚未开放或当前不可用。')
      }
      if (change === 'recheck') {
        const refreshed = await recheckFeedRows(items.value, recheck, active)
        if (active()) {
          items.value = refreshed.rows
          if (refreshed.failed) {
            recheckFailed.value = true
            page.error.value = '部分内容暂未核对，请重试。'
          }
        }
        return
      }
      try {
        const result = await takeFeedBatch(
          change === 'first' ? emptyFeedRound<PublicPost>() : round,
          limit,
          (cursor) =>
            listWhisperPosts(
              { limit, ...(cursor ? { cursor } : {}) },
              { keyword: keyword.value, sort: sort.value },
            ),
          matches,
          recheck,
          active,
          change === 'replace',
        )
        if (!result || !active()) return
        round = result.round
        cursor.value = feedCursor(round)
        cursorInvalid.value = false
        if (result.items.length || change !== 'append') {
          items.value = change === 'append' ? [...items.value, ...result.items] : result.items
          if (change !== 'append') {
            scrollTop = 0
            uni.pageScrollTo({ scrollTop: 0, duration: 0 })
          }
        }
        ready.value = true
      } catch (failure) {
        if (!active()) return
        if (failure instanceof FeedRecheckError) {
          round.remainder = failure.rows
          cursor.value = feedCursor(round)
        }
        if (
          failure instanceof FeedCursorError ||
          (change !== 'first' &&
            failure instanceof RequestError &&
            [400, 409].includes(failure.statusCode))
        ) {
          cursorInvalid.value = true
          page.error.value = '分页已变化，请再次点击换一批。'
        } else page.error.value = '读取未完成，已保留可用内容和进度，请重试。'
      }
    })
  }
  async function load(more = false) {
    if (plaza) return advance(more ? 'append' : 'first')
    if (more && !cursor.value) return
    const previous = more ? cursor.value! : undefined
    await page.read(async (active) => {
      if (!more) await module.refresh(false)
      if (!active()) return
      if (!module.config?.enabled) throw new Error('悄悄话尚未开放或当前不可用。')
      const result = await listWhisperPosts(
        { limit, ...(previous ? { cursor: previous } : {}) },
        { keyword: keyword.value, sort: sort.value },
      )
      if (!active()) return
      if (!more) seen.clear()
      const merged = mergeWhisperPage(more ? items.value : [], result, previous, seen)
      items.value = merged.items
      cursor.value = merged.cursor
      ready.value = true
    }, more)
  }
  async function search(value: string, order: ContentSort) {
    if (page.busy.value || page.writing.value || page.retryReady.value) return
    keyword.value = value
    sort.value = order
    clear()
    await load()
  }
  const hug = useWhisperHug(
    page,
    (id) => items.value.find((item) => item.id === id),
    (post) => {
      items.value = items.value.map((item) => (item.id === post.id ? post : item))
    },
    () => load(),
  )
  page.onRefresh(() => load())
  function leave() {
    entry++
  }
  onHide(leave)
  onUnload(leave)
  onShow(async () => {
    const run = ++entry
    const epoch = session.getEpoch()
    const active = () => run === entry && epoch === session.getEpoch()
    const savedPosition = scrollTop
    const before = items.value.map((item) => item.id)
    if (plaza && ready.value) await advance('recheck')
    else await load()
    if (active() && ready.value && plaza) {
      const restored = await restoreFeedHashtagOrigin(
        'whisper',
        before,
        items.value.map((item) => item.id),
        active,
      )
      if (!restored && savedPosition > 0) {
        await nextTick()
        if (active()) uni.pageScrollTo({ scrollTop: savedPosition, duration: 0 })
      }
    }
  })
  useLoginRefresh(() => load())
  return {
    ...page,
    items,
    cursor,
    ready,
    cursorInvalid,
    recheckFailed,
    retryRecheck: () => advance('recheck'),
    keyword,
    sort,
    load,
    search,
    hug,
    nextBatch: () => advance(cursor.value && !cursorInvalid.value ? 'replace' : 'first'),
  }
}

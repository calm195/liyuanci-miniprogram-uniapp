import { ref, watch, getCurrentInstance, onUnmounted } from 'vue'
import { onHide, onUnload } from '@dcloudio/uni-app'
import { request, RequestError } from '@/utils/request'
import { session } from '@/utils/session'

type CommentKind = 'wish' | 'whisper' | 'guide'
export type CommentWindow<T> = {
  authoritative?: boolean
  focus?: boolean
  state: 'visible'
  section: 'comments' | 'supplements'
  root_id: string
  target_id: string
  root: T
  replies?: T[]
  before_cursor?: string | null
  after_cursor?: string | null
  replies_before_cursor?: string | null
  replies_after_cursor?: string | null
  parent_content_version?: number
}
type Intent = {
  id: string
  version?: number
  revision?: number | string
  serial: number
  due: number
  reads: number
  failures: number
  state: 'waiting' | 'visible' | 'closed'
  manual?: boolean
  history?: boolean
  bindParent?: boolean
}
type Result<T> = CommentWindow<T> | { state: 'pending' | 'closed' }
type Queue = { serial: number; intents: Map<string, Intent> }
const targets = new Map<string, Queue>()
let activeEpoch = -1
let blockedUntil = 0
const rootPause = new Map<CommentKind, number>()
function scopedKey(kind: CommentKind, target: string) {
  const epoch = session.getEpoch()
  if (epoch !== activeEpoch) {
    activeEpoch = epoch
    targets.clear()
    blockedUntil = 0
    rootPause.clear()
  }
  return kind + ':' + target
}
export function discardCommentLocation(kind: CommentKind, target: string) {
  targets.delete(scopedKey(kind, target))
}

// 只暂存用户指定的发言标识。原页读到最新父内容后绑定版本并调用原定位接口。
export function locateFromHistory(kind: CommentKind, target: string, id: string, version?: number) {
  if (!session.getToken() || !target || !id) return
  const key = scopedKey(kind, target)
  const page: Queue = targets.get(key) ?? { serial: 0, intents: new Map() }
  page.intents.set(id, {
    id,
    version,
    serial: ++page.serial,
    due: 0,
    reads: 0,
    failures: 0,
    state: 'waiting',
    manual: true,
    history: true,
    bindParent: true,
  })
  targets.set(key, page)
  return () => {
    if (page.intents.get(id)?.bindParent) page.intents.delete(id)
  }
}

export function useCommentLocation<
  T extends {
    id: string
    parent_content_version?: number
    content_version?: number
    root_id?: string | null
    reply_to_comment_id?: string | null
    wish_id?: string
    post_id?: string
    guide_id?: string
    root_comment_id?: string | null
  },
>(
  kind: CommentKind,
  target: () => string,
  revision: () => string | number | undefined = () => undefined,
) {
  const highlighted = ref('')
  const feedback = ref<{ id: string; message: string; available: boolean; done: boolean }[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  let flash: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let mutation = 0
  const invalidated = new Map<string, number>()
  function invalidate(id: string) {
    invalidated.set(id, ++mutation)
    if (highlighted.value === id) highlighted.value = ''
    dirty.delete(id)
  }
  function stale(rows: T[], serial: number) {
    return rows.some((row) =>
      [row.id, row.root_id, row.root_comment_id, row.reply_to_comment_id].some(
        (id) => id && (invalidated.get(id) ?? 0) > serial,
      ),
    )
  }
  const running = new Set<Intent>()
  let interrupted = false
  const dirty = new Map<string, CommentWindow<T>>()
  const checking = new Map<string, CommentWindow<T>>()
  let offline = false
  function network(status: { isConnected: boolean }) {
    offline = !status.isConnected
    if (offline) clearTimeout(timer)
    else resume()
  }
  function detach() {
    if (typeof uni !== 'undefined') uni.offNetworkStatusChange?.(network)
  }
  let resume = () => {}
  let check = () => false
  let apply: (window: CommentWindow<T>, focus: boolean) => void
  let finish: ((id: string, visible: boolean) => void) | undefined
  let editing: () => boolean
  function queue() {
    const key = scopedKey(kind, target())
    let page = targets.get(key)
    if (!page) {
      page = { serial: 0, intents: new Map() }
      targets.set(key, page)
    }
    return page
  }
  function update() {
    const list = [...queue().intents.values()]
    // 审核跟进只在内存中进行，不在评论页显示等待状态或重试提示。
    feedback.value = list
      .filter((i) => i.state !== 'waiting')
      .map((i) => ({
        id: i.id,
        done: true,
        available: i.state === 'visible',
        message:
          '第 ' +
          i.serial +
          ' 条 · ' +
          (i.state === 'visible' ? '已公开' : i.history ? '当前不可定位' : '未公开'),
      }))
  }
  function stop() {
    generation++
    clearTimeout(timer)
    clearTimeout(flash)
    highlighted.value = ''
    running.clear()
    dirty.clear()
    invalidated.clear()
    checking.clear()
    detach()
    check = () => false
    resume = () => {}
  }
  function clear() {
    stop()
    discardCommentLocation(kind, target())
    feedback.value = []
  }
  onHide(stop)
  onUnload(stop)
  watch(
    () => session.getEpoch(),
    () => {
      stop()
      feedback.value = []
      scopedKey(kind, target())
    },
    { flush: 'sync' },
  )
  function interrupt() {
    interrupted = true
    highlighted.value = ''
  }
  function remember(id: string, version?: number) {
    if (!id || !target() || !session.getToken()) return
    const page = queue()
    if (page.intents.get(id)?.version === version && page.intents.has(id)) return
    if (page.intents.has(id)) invalidate(id)
    page.intents.set(id, {
      id,
      version,
      revision: revision(),
      serial: ++page.serial,
      due: 0,
      reads: 0,
      failures: 0,
      state: 'waiting',
    })
    interrupted = false
    highlighted.value = ''
    update()
    resume()
  }
  function dismiss(id: string) {
    if (queue().intents.get(id)?.state === 'waiting') invalidate(id)
    queue().intents.delete(id)
    update()
  }
  function jump(id: string) {
    const i = queue().intents.get(id)
    if (!i || i.state !== 'visible' || !check()) return
    i.manual = true
    i.state = 'waiting'
    i.due = 0
    interrupted = false
    update()
    resume()
  }
  function revealed(id: string) {
    if (id !== highlighted.value) return
    dismiss(id)
    clearTimeout(flash)
    flash = setTimeout(() => {
      if (highlighted.value === id) highlighted.value = ''
    }, 2800)
  }
  async function locate(
    active: () => boolean,
    accept: (window: CommentWindow<T>, focus: boolean) => void,
    onFinish?: (id: string, visible: boolean) => void,
    isEditing: () => boolean = () => false,
  ) {
    if (!target() || !session.getToken()) return
    const page = queue()
    const key = scopedKey(kind, target())
    const epoch = session.getEpoch()
    for (const intent of page.intents.values()) {
      if (intent.bindParent) {
        intent.revision = revision()
        intent.bindParent = false
      }
      if (intent.revision !== revision()) page.intents.delete(intent.id)
    }
    check = () =>
      active() &&
      session.getEpoch() === epoch &&
      targets.get(key) === page &&
      target() !== '' &&
      scopedKey(kind, target()) === key
    apply = accept
    finish = onFinish
    editing = isEditing
    detach()
    if (typeof uni !== 'undefined') uni.onNetworkStatusChange?.(network)
    offline = false
    function sameParent(window: CommentWindow<T>) {
      const parent = revision()
      return (
        (kind === 'guide' || parent === undefined || window.parent_content_version === parent) &&
        [window.root, ...(window.replies ?? [])].every(
          (r) =>
            (r.parent_content_version === undefined || r.parent_content_version === parent) &&
            (!r.wish_id || r.wish_id === target()) &&
            (!r.post_id || r.post_id === target()) &&
            (!r.guide_id || r.guide_id === target()),
        ) &&
        !window.replies?.some((r) => (r.root_comment_id ?? r.root_id) !== window.root_id)
      )
    }
    function throttle(e: unknown, until: number) {
      if (e instanceof RequestError && e.statusCode === 429)
        blockedUntil = Math.max(
          blockedUntil,
          Number.isSafeInteger(e.retryAfter) && e.retryAfter! > 0
            ? Date.now() + e.retryAfter! * 1000
            : until,
        )
    }
    // 定位窗口可并发写到同一楼。待本批返回后再确认这楼的实时回复数和连续首页。
    async function refreshRoot(previous: CommentWindow<T>) {
      const id = previous.root_id
      const run = generation
      const version = revision()
      const serial = mutation
      const current = () =>
        check() && run === generation && revision() === version && !dirty.has(id)
      try {
        const base = { wish: '/wishes/', guide: '/guides/', whisper: '/whispers/posts/' }[kind]
        const result = await request<
          Pick<
            CommentWindow<T>,
            'root' | 'replies' | 'replies_after_cursor' | 'parent_content_version'
          >
        >({
          url: base + encodeURIComponent(target()) + '/comments/' + encodeURIComponent(id),
          silent: true,
        })
        if (!current() || result.root?.id !== id || !Array.isArray(result.replies)) return
        const fresh: CommentWindow<T> = {
          ...result,
          authoritative: true,
          root_id: id,
          target_id: id,
          state: 'visible',
          section: previous.section,
        }
        if (stale([fresh.root, ...(fresh.replies ?? [])], serial)) {
          dirty.set(id, previous)
          return
        }
        if (sameParent(fresh)) apply(fresh, false)
      } catch (e) {
        if (!current()) return
        if (e instanceof RequestError && [403, 404, 410].includes(e.statusCode)) finish?.(id, false)
        if (e instanceof RequestError && e.statusCode === 429) {
          rootPause.set(
            kind,
            Math.max(
              rootPause.get(kind) ?? 0,
              Date.now() +
                (Number.isSafeInteger(e.retryAfter) && e.retryAfter! > 0 ? e.retryAfter! : 1) *
                  1000,
            ),
          )
          dirty.set(id, previous)
        }
      } finally {
        if (run === generation && checking.get(id) === previous) {
          checking.delete(id)
          resume()
        }
      }
    }

    update()
    function pump() {
      clearTimeout(timer)
      if (!check() || offline) return
      const now = Date.now()
      const due = [...page.intents.values()]
        .filter((i) => i.state === 'waiting' && !running.has(i))
        .sort((a, b) => a.due - b.due || a.serial - b.serial)
      const latest = due.find((i) => i.serial === page.serial)
      if (latest && latest.due <= now) due.unshift(...due.splice(due.indexOf(latest), 1))
      // 最新一条到期前预留一个位置，旧目标按到期时间轮转。
      while (
        due.length &&
        running.size + checking.size < (latest && latest.due > now ? 2 : 3) &&
        blockedUntil <= now &&
        (!blockedUntil || running.size === 0)
      ) {
        const i = due[0]!
        if (i.due > now) break
        due.shift()
        running.add(i)
        void read(i)
      }
      const pause = rootPause.get(kind) ?? 0
      if (!running.size && dirty.size && pause <= now) {
        for (const [id, window] of dirty) {
          if (checking.size >= 2) break
          if (checking.has(id)) continue
          dirty.delete(id)
          checking.set(id, window)
          void refreshRoot(window)
        }
      }
      if (running.size + checking.size >= 3) return
      const rootDue = dirty.size && !running.size && pause > now ? pause : Infinity
      if (!due.length || (blockedUntil && running.size)) {
        if (rootDue !== Infinity) timer = setTimeout(pump, rootDue - now)
        return
      }
      const next = latest && latest.due > now && running.size >= 2 ? latest : due[0]!
      timer = setTimeout(
        pump,
        Math.max(1, Math.min(rootDue, Math.max(blockedUntil, next.due)) - now),
      )
    }
    async function read(i: Intent) {
      const run = generation
      const current = () =>
        run === generation && check() && page.intents.get(i.id) === i && revision() === i.revision
      const serial = mutation
      const started = Date.now()
      try {
        const url =
          '/me/comment-locations/' +
          kind +
          '/' +
          encodeURIComponent(target()) +
          '/' +
          encodeURIComponent(i.id) +
          (i.version ? '?expected_content_version=' + i.version : '')
        const window = await request<Result<T>>({ url, silent: true })
        if (!current()) return
        if (started >= blockedUntil) blockedUntil = 0
        if (window.state === 'pending') {
          i.failures = 0
          i.due = started + Math.min(3, ++i.reads) * 1000
          return
        }
        if (window.state === 'closed') {
          i.state = 'closed'
          invalidate(i.id)
          finish?.(i.id, false)
          return
        }
        if (
          window.state !== 'visible' ||
          window.target_id !== i.id ||
          window.root?.id !== window.root_id
        )
          throw new Error('目标不匹配')
        const rows = [window.root, ...(window.replies ?? [])]
        if (stale(rows, serial)) {
          i.due = 0
          return
        }
        const row = rows.find((row) => row.id === i.id)
        if (
          !row ||
          rows.filter((r) => r.id === i.id).length !== 1 ||
          (i.version && row.content_version !== i.version) ||
          !sameParent(window) ||
          !(window.section === 'comments' || (kind === 'wish' && window.section === 'supplements'))
        )
          throw new Error('楼层版本不匹配')
        if (window.section === 'comments') dirty.set(window.root_id, window)
        const focus = !!(i.manual || page.serial === i.serial) && !interrupted && !editing()
        apply(window, focus)
        if (focus) highlighted.value = i.id
        i.state = 'visible'
        finish?.(i.id, true)
      } catch (e) {
        if (!current()) return
        if (e instanceof RequestError && [401, 403, 404, 410].includes(e.statusCode)) {
          i.state = 'closed'
          invalidate(i.id)
          finish?.(i.id, false)
          return
        }
        i.due = Date.now() + Math.min(15, 2 ** i.failures++) * 1000
        throttle(e, i.due)
      } finally {
        if (run === generation) {
          running.delete(i)
          if (check()) {
            update()
            resume()
          }
        }
      }
    }
    resume = pump
    pump()
  }
  return {
    highlighted,
    feedback,
    invalidate,
    tracks: (id: string, version: number) => {
      const intent = queue().intents.get(id)
      return !!intent && intent.version === version && intent.state === 'waiting'
    },
    remember,
    locate,
    clear,
    stop,
    revealed,
    jump,
    dismiss,
    interrupt,
  }
}

export function mergeLocated<T extends { id: string }>(existing: T[], additions: T[]) {
  return [...new Map([...existing, ...additions].map((item) => [item.id, item])).values()]
}

// 本人记录只跟进在屏的待审行。可见区域和记录版本在读取前后分别校验。
export function useOwnCommentRefresh<
  T extends { id: string; status: string; version: number; content_version: number },
>(
  rows: () => T[],
  read: (id: string) => Promise<T>,
  replace: (record: T, fresh: T | null) => void,
  tracked: (record: T) => boolean = () => false,
) {
  const page = getCurrentInstance()?.proxy
  const schedule = new Map<string, { reads: number; due: number; failures: number }>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let turn = 0
  const waiting = () =>
    rows().filter(
      (i) =>
        ['scanning', 'review_pending', 'pending_scan', 'pending_review'].includes(i.status) &&
        !tracked(i),
    )
  function stop() {
    turn++
    clearTimeout(timer)
  }
  function start() {
    stop()
    if (!waiting().length || !page || typeof uni === 'undefined' || !session.getToken()) return
    const run = turn
    const epoch = session.getEpoch()
    const current = () => run === turn && epoch === session.getEpoch()
    async function cycle() {
      if (!page || !current() || !waiting().length) return
      const height = uni.getWindowInfo().windowHeight
      const query = uni.createSelectorQuery().in(page)
      query.selectAll('.ce-record').boundingClientRect()
      query.exec(async (result) => {
        if (!current()) return
        const visible = new Set(
          (result[0] ?? [])
            .filter((r: { top: number; bottom: number }) => r.bottom > 0 && r.top < height)
            .map((r: { dataset: { commentId: string } }) => r.dataset.commentId),
        )
        const now = Date.now()
        const due = waiting()
          .filter((i) => visible.has(i.id))
          .map((row) => {
            const key = row.id + ':' + row.content_version
            const job = schedule.get(key) ?? { reads: 0, due: 0, failures: 0 }
            schedule.set(key, job)
            return { row, job }
          })
          .filter((i) => i.job.due <= now)
          .sort((a, b) => a.job.due - b.job.due)
          .slice(0, 3)
        await Promise.all(
          due.map(async ({ row, job }) => {
            const valid = () => current() && waiting().includes(row)
            try {
              const fresh = await read(row.id)
              if (!valid() || fresh.id !== row.id || fresh.version < row.version) return
              job.due = now + 1000 * Math.min(3, ++job.reads)
              job.failures = 0
              replace(row, fresh)
            } catch (failure) {
              if (!valid()) return
              const e = failure as { statusCode?: number; retryAfter?: number }
              if ([401, 403, 404, 410].includes(e.statusCode ?? 0)) {
                replace(row, null)
                return
              }
              const delay =
                e.statusCode === 429 && Number.isSafeInteger(e.retryAfter) && e.retryAfter! > 0
                  ? e.retryAfter!
                  : Math.min(15, 2 ** job.failures++)
              job.due = Date.now() + delay * 1000
            }
          }),
        )
        if (current() && waiting().length) timer = setTimeout(cycle, 1000)
      })
    }
    timer = setTimeout(cycle, 1000)
  }
  onHide(stop)
  onUnload(stop)
  onUnmounted(stop)
  watch(
    () => session.getEpoch(),
    () => {
      stop()
      schedule.clear()
    },
    { flush: 'sync' },
  )
  return { start, stop }
}

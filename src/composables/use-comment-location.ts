import { ref } from 'vue'
import { request, RequestError } from '@/utils/request'
import { session } from '@/utils/session'

type CommentKind = 'wish' | 'whisper' | 'guide'
export type CommentWindow<T> = {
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
}
type Intent = { id: string; revision?: string | number; epoch: number }
const targets = new Map<string, Intent>()
let activeEpoch = -1

function scopedKey(kind: CommentKind, target: string) {
  const epoch = session.getEpoch()
  if (epoch !== activeEpoch) {
    activeEpoch = epoch
    targets.clear()
  }
  return kind + ':' + target
}

export function useCommentLocation<T extends { id: string }>(
  kind: CommentKind,
  target: () => string,
  revision: () => string | number | undefined = () => undefined,
) {
  const highlighted = ref('')
  function remember(id: string) {
    if (!id || !target() || !session.getToken()) return
    targets.set(scopedKey(kind, target()), { id, revision: revision(), epoch: session.getEpoch() })
  }
  function clear() {
    discardCommentLocation(kind, target())
    highlighted.value = ''
  }
  async function locate(active: () => boolean, apply: (window: CommentWindow<T>) => void) {
    highlighted.value = ''
    const key = scopedKey(kind, target())
    const intent = targets.get(key)
    if (!intent || !session.getToken()) return
    if (intent.revision !== revision()) {
      clear()
      return
    }
    const current = () =>
      active() && intent.epoch === session.getEpoch() && targets.get(key) === intent
    try {
      const window = await request<CommentWindow<T> | { state: 'pending' | 'closed' }>({
        url:
          '/me/comment-locations/' +
          kind +
          '/' +
          encodeURIComponent(target()) +
          '/' +
          encodeURIComponent(intent.id),
        silent: true,
      })
      if (!current()) return
      if (window.state === 'closed') clear()
      if (window.state !== 'visible') return
      if (window.target_id !== intent.id || window.root.id !== window.root_id) return
      apply(window)
      highlighted.value = intent.id
    } catch (failure) {
      if (
        current() &&
        failure instanceof RequestError &&
        [401, 403, 404, 410].includes(failure.statusCode)
      )
        clear()
    }
  }
  function revealed(id: string) {
    const key = scopedKey(kind, target())
    if (id === highlighted.value && targets.get(key)?.id === id) targets.delete(key)
  }
  return { highlighted, remember, locate, clear, revealed }
}

export function discardCommentLocation(kind: CommentKind, target: string) {
  targets.delete(scopedKey(kind, target))
}

export function mergeLocated<T extends { id: string }>(existing: T[], additions: T[]) {
  return [...new Map([...existing, ...additions].map((item) => [item.id, item])).values()]
}

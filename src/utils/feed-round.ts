export type FeedRound<T> = {
  cursor?: string | null
  remainder: T[]
  shown: Set<string>
  requested: Set<string>
}

export function emptyFeedRound<T>(): FeedRound<T> {
  return { remainder: [], shown: new Set(), requested: new Set() }
}

type FeedPage<T> = { items: T[]; next_cursor: string | null }

export class FeedCursorError extends Error {}

export class FeedRecheckError<T> extends Error {
  readonly rows: T[]

  constructor(rows: T[]) {
    super('部分内容暂未核对，可保留当前浏览位置重试。')
    this.rows = rows
  }
}

// 若取下一页或复核失败，当前轮次的游标和余项保持原值，重试可从同一位置继续。
export async function takeFeedBatch<T extends { id: string }>(
  previous: FeedRound<T>,
  size: number,
  fetchPage: (cursor?: string) => Promise<FeedPage<T>>,
  matches: (item: T) => boolean,
  recheck: (item: T) => Promise<T | undefined>,
  active: () => boolean,
  restartWhenEmpty = false,
): Promise<{ round: FeedRound<T>; items: T[] } | undefined> {
  const shown = new Set(previous.shown)
  const requested = new Set(previous.requested)
  let cursor = previous.cursor
  const remainder: T[] = []
  const items: T[] = []
  function consume(candidates: T[]) {
    const pooled = new Set(remainder.map((item) => item.id))
    for (const item of candidates) {
      if (!matches(item) || shown.has(item.id) || pooled.has(item.id)) continue
      if (items.length < size) {
        shown.add(item.id)
        items.push(item)
      } else {
        pooled.add(item.id)
        remainder.push(item)
      }
    }
  }
  const visible = await recheckFeedRows(previous.remainder, recheck, active)
  if (!active()) return undefined
  if (visible.failed) throw new FeedRecheckError(visible.rows)
  consume(visible.rows)
  while (items.length < size && cursor !== null && active()) {
    if (cursor && requested.has(cursor)) throw new FeedCursorError('分页已变化，请重新开始。')
    if (cursor) requested.add(cursor)
    const page = await fetchPage(cursor)
    if (!active()) return undefined
    cursor = page.next_cursor ?? null
    if (cursor && requested.has(cursor)) throw new FeedCursorError('分页已变化，请重新开始。')
    consume(page.items)
  }
  if (!active()) return undefined
  // 换批遇到尾页全部失效时最多重取一次首页。失败仍由调用方保留原批和原游标。
  if (restartWhenEmpty && !items.length && previous.cursor !== undefined)
    return takeFeedBatch(emptyFeedRound<T>(), size, fetchPage, matches, recheck, active)
  return { round: { cursor, remainder, shown, requested }, items }
}

export async function recheckFeedRows<T>(
  rows: T[],
  recheck: (item: T) => Promise<T | undefined>,
  active: () => boolean,
): Promise<{ rows: T[]; failed: boolean }> {
  const result: T[] = []
  let failed = false
  for (let offset = 0; offset < rows.length && active(); offset += 5) {
    const batch = rows.slice(offset, offset + 5)
    const checks = await Promise.allSettled(batch.map(recheck))
    checks.forEach((check, index) => {
      if (check.status === 'rejected') {
        failed = true
        result.push(batch[index]!)
      } else if (check.value !== undefined) result.push(check.value)
    })
  }
  return { rows: result, failed }
}

export function feedCursor<T extends { id: string }>(round: FeedRound<T>): string | null {
  return round.remainder[0]?.id ?? round.cursor ?? null
}

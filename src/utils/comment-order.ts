// 公开根楼和回复以审核公开时间及 ID 升序排列。保留微秒精度以匹配服务端游标。
export function mergePublicComments<T extends { id: string }>(
  first: T[],
  additions: T[],
  publishedAt: (item: T) => string | null | undefined,
): T[] {
  const rows = new Map(first.map((item) => [item.id, item]))
  function version(item: T | undefined) {
    return (item as { version?: number } | undefined)?.version ?? 0
  }
  for (const item of additions) {
    const prev = rows.get(item.id)
    if (!prev || version(item) >= version(prev)) rows.set(item.id, item)
  }
  function point(item: T) {
    const time = publishedAt(item) || ''
    const date = Date.parse(time)
    const fraction = /\.(\d+)/.exec(time)?.[1]?.padEnd(9, '0').slice(3) || '000000'
    return [Number.isFinite(date) ? date : 0, Number(fraction)] as const
  }
  return [...rows.values()].sort((left, right) => {
    const [leftTime, leftFraction] = point(left)
    const [rightTime, rightFraction] = point(right)
    return (
      leftTime - rightTime ||
      leftFraction - rightFraction ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
    )
  })
}

/** 零条是本次服务端的明确结论。旧响应没有数量时，仅允许展开实际读到的回复。 */
export function canExpandReplies(count: number | null | undefined, items?: readonly unknown[]) {
  return count == null ? !!items?.length : Number.isSafeInteger(count) && count > 0
}

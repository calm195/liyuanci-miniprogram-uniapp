import { ref, shallowRef } from 'vue'
import { mergeResourcePage } from '@/utils/resources'
import type { ResourcePage } from '@/types/resource'
import { RequestError } from '@/utils/request'

// 只记住已看过的分页深度。重新显示页面时重验这些页的权限、上下架和评价数。
export function useLearningList<T extends { id: string }>(
  fetch: (cursor?: string) => Promise<ResourcePage<T>>,
) {
  const rows = shallowRef<T[]>([]),
    cursor = ref<string | null>(null)
  let depth = 1,
    seen = new Set<string>()
  function clear() {
    rows.value = []
    cursor.value = null
    seen = new Set()
  }
  function reset() {
    depth = 1
    clear()
  }
  async function read(active: () => boolean) {
    let next: string | undefined,
      merged: T[] = []
    const visited = new Set<string>()
    for (let i = 0; i < depth; i++) {
      let result: ResourcePage<T>
      try {
        result = await fetch(next)
      } catch (err) {
        if (next && err instanceof RequestError && err.statusCode === 400 && active()) {
          reset()
          return read(active)
        }
        throw err
      }
      if (!active()) return
      merged = mergeResourcePage(merged, result, next, visited)
      next = result.next_cursor ?? undefined
      if (!next) {
        depth = i + 1
        break
      }
    }
    rows.value = merged
    cursor.value = next ?? null
    seen = visited
  }
  async function more(active: () => boolean) {
    const from = cursor.value
    if (!from) return
    const result = await fetch(from)
    if (!active()) return
    try {
      rows.value = mergeResourcePage(rows.value, result, from, seen)
    } catch (err) {
      cursor.value = null
      throw err
    }
    cursor.value = result.next_cursor
    depth++
  }
  return { rows, cursor, read, more, reset, clear }
}

import type { ResourcePage, ResourceSummary } from '../types/resource.ts'
import { materialKinds } from '../types/learning.ts'
import { mergeResourcePage } from './resources.ts'
export function resourceContext(
  item: Pick<
    ResourceSummary,
    'category' | 'course_name' | 'offering_id' | 'teacher_name' | 'college_name' | 'kind'
  >,
) {
  if (!item.course_name) return item.category.name
  return [
    item.course_name,
    item.offering_id ? `${item.teacher_name ?? ''}老师专属` : '课程通用',
    item.college_name,
    item.kind && materialKinds[item.kind],
  ]
    .filter(Boolean)
    .join(' · ')
}
export function learningLink(
  page:
    | 'course'
    | 'comments'
    | 'results'
    | 'topic'
    | 'teacher'
    | 'teachers'
    | 'application-form'
    | 'applications'
    | 'application',
  values: Record<string, string | null | undefined> = {},
) {
  const qs = Object.entries(values)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join('&')
  return `/pages/resources/${page}${qs ? '?' + qs : ''}`
}
export async function collectLearningPages<T extends { id: string }>(
  fetch: (cursor?: string) => Promise<ResourcePage<T>>,
  active: () => boolean,
) {
  let cursor: string | undefined,
    items: T[] = []
  const seen = new Set<string>()
  do {
    const page = await fetch(cursor)
    if (!active()) return []
    items = mergeResourcePage(items, page, cursor, seen)
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return items
}
